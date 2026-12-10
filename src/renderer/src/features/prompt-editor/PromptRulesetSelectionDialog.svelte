<script module lang="ts">
  /** Set Ruleset stages a choice for confirmation; Copy with Ruleset sets and copies the clicked choice. */
  export type RulesetDialogMode = 'set-ruleset' | 'copy-with-ruleset'
</script>

<script lang="ts">
  import { getLibraryCollectionEntries } from '@shared/domain/library/Project'
  import { PromptRulesetStatus } from '@shared/domain/prompt-ruleset/PromptRuleset'
  import { NO_RULESET_LABEL } from '@renderer/common/emptyStateText'
  import { getLiveCollectionsContext } from '@renderer/app/liveCollectionsContext'
  import { SvelteSet } from 'svelte/reactivity'
  import { Ban, Check, Copy, FolderOpen, Layers } from '@lucide/svelte'
  import Button from '@renderer/common/cthulhu-ui/buttons/Button.svelte'
  import Dialog from '@renderer/common/cthulhu-ui/dialogs/Dialog.svelte'
  import CopyLayersIcon from '@renderer/common/icons/CopyLayersIcon.svelte'
  import IconCell from '@renderer/common/cthulhu-ui/layout/IconCell.svelte'
  import Separator from '@renderer/common/cthulhu-ui/layout/Separator.svelte'
  import SelectionIndicator from '@renderer/common/cthulhu-ui/forms/SelectionIndicator.svelte'
  import { type PromptRulesetReference } from '@shared/domain/prompt/Prompt'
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
  import { hasPromptTextToken } from './promptRulesetEngine'
  import { getMarkdownContentCategoryOrder } from '@shared/domain/markdown-content/MarkdownContent'

  // Virtual rows used to render complete collection cards and their category entries.
  type RulesetDialogRow =
    | {
        kind: 'base-collection-header'
        collection: PromptCollection
        rulesetCount: number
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
        kind: 'ruleset'
        collectionId: string
        rulesetId: string
        indentCount: number
        isLastRow: boolean
      }
    | {
        kind: 'base-collection-footer'
        collectionId: string
      }

  // Props received by a virtualized base-collection header snippet.
  type BaseCollectionHeaderRowProps = VirtualWindowRowComponentProps<
    Extract<RulesetDialogRow, { kind: 'base-collection-header' }>
  >

  // Props received by the spacing row between a base-collection header and its content.
  type BaseCollectionHeaderSpacerRowProps = VirtualWindowRowComponentProps<
    Extract<RulesetDialogRow, { kind: 'base-collection-header-spacer' }>
  >

  // Props received by a virtualized category snippet.
  type CategoryRowProps = VirtualWindowRowComponentProps<
    Extract<RulesetDialogRow, { kind: 'category' }>
  >

  // Props received by a virtualized ruleset-option snippet.
  type RulesetRowProps = VirtualWindowRowComponentProps<
    Extract<RulesetDialogRow, { kind: 'ruleset' }>
  >

  // Props received by a virtualized base-collection footer snippet.
  type BaseCollectionFooterRowProps = VirtualWindowRowComponentProps<
    Extract<RulesetDialogRow, { kind: 'base-collection-footer' }>
  >

  // Public inputs and ordered-selection callback for the two dialog variants.
  type Props = {
    open?: boolean
    libraryId: string | null
    /** Identifies the item being copied in the picker instructions. */
    itemLabel: 'task' | 'routine'
    selectedRulesets?: PromptRulesetReference[] | null
    mode?: RulesetDialogMode
    onselect: (rulesets: PromptRulesetReference[] | null) => void | Promise<void>
    /** Applies a choice and copies the composed prompt from either dialog mode. */
    onselectandcopy: (rulesets: PromptRulesetReference[] | null) => void | Promise<void>
  }

  let {
    open = $bindable(false),
    libraryId,
    itemLabel,
    selectedRulesets,
    mode = 'set-ruleset',
    onselect,
    onselectandcopy
  }: Props = $props()

  /** App-lifetime live queries, so mounting this component subscribes to nothing new. */
  const liveCollections = getLiveCollectionsContext()
  // Reactive libraries determine which ruleset collections appear in the dialog.
  const libraryQuery = liveCollections.libraries
  // Reactive collections provide the complete ruleset-category hierarchy.
  const promptCollectionQuery = liveCollections.promptCollections
  // Reactive authoritative rulesets keep picker titles and token eligibility current.
  const promptRulesetQuery = liveCollections.promptRulesets
  // Reactive category metadata supplies category rows inside each ruleset collection.
  const categoryQuery = liveCollections.categories
  // Collection expansion is local to one opening of the dialog.
  /** Category IDs collapsed within the ruleset picker. */
  const collapsedCategoryIds = new SvelteSet<string>()
  // Ordered available IDs stage full-dialog edits until confirmation.
  let stagedRulesetIds = $state<string[]>([])
  // Tracks the opening edge so staging is initialized exactly once per opening.
  let wasOpen = $state(false)
  /** Distinguishes confirming an existing hidden selection from choosing a replacement. */
  let selectionChanged = $state(false)
  /** Archived references retained invisibly until an explicit choice replaces them. */
  const hasArchivedSelection = $derived((selectedRulesets ?? []).some((reference) =>
    promptRulesetQuery.data.some((ruleset) => ruleset.id === reference.id && ruleset.status === PromptRulesetStatus.Archived)))
  // Calculated virtual row extent lets short ruleset collections size the dialog to their content.
  let rulesetTreeContentHeightPx = $state(0)

  // Library currently supplying the ruleset collections.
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
  // Titles for rulesets that can actually wrap prompt text.
  const rulesetTitleById = $derived.by(() =>
    Object.fromEntries(
      promptRulesetQuery.data.flatMap((ruleset) =>
        ruleset.status !== PromptRulesetStatus.Archived && ruleset.loadingState === 'full' && hasPromptTextToken(ruleset.rulesetText)
          ? [[ruleset.id, getPromptDisplayTitle(ruleset)] as const]
          : []
      )
    )
  )
  // Recursive usable-ruleset totals drive both collection visibility and header summaries.
  const availableRulesetCountByCollectionId = $derived.by(() => {
    const counts: Record<string, number> = {}

    const countAvailableRulesets = (collection: PromptCollection): number => {
      if (counts[collection.id] !== undefined) return counts[collection.id]

      const count = getMarkdownContentCategoryOrder(collection).categories
        .flatMap((group) => group.entries)
        .reduce(
          (total, entry) =>
            total + (entry.kind === 'ruleset' && rulesetTitleById[entry.id] ? 1 : 0),
          0
        )
      counts[collection.id] = count
      return count
    }

    for (const collection of promptCollectionQuery.data) {
      if (collection.kind === 'ruleset') countAvailableRulesets(collection)
    }
    return counts
  })
  // ruleset collections with usable descendants retain library ordering.
  const rulesetCollections = $derived.by(() =>
    (selectedLibrary ? getLibraryCollectionEntries(selectedLibrary) : []).flatMap((entry) => {
      const collection = promptCollectionById[entry.id]
      return collection?.kind === 'ruleset' && availableRulesetCountByCollectionId[collection.id] > 0
        ? [collection]
        : []
    })
  )
  // Dialog icon matches the editor button that opened it.
  const dialogIcon = $derived(mode === 'copy-with-ruleset' ? CopyLayersIcon : Layers)
  // Title used for display and the accessible dialog name.
  const dialogTitle = $derived(mode === 'copy-with-ruleset' ? 'Copy with Ruleset' : 'Set Ruleset')
  // Subtitle explains whether selection is staged or immediate.
  const dialogSubtitle = $derived(
    mode === 'copy-with-ruleset'
      ? `Click a ruleset to set it and copy this ${itemLabel}.`
      : `Choose one ruleset, or use the ${itemLabel} exactly as written. Double-click an option to set it and copy the ${itemLabel}.`
  )
  // Shared row control switches from single-choice markers to copy glyphs in Copy with Ruleset.
  const selectionControl = $derived(mode === 'copy-with-ruleset' ? 'copy' : 'radio')

  // Keeps only the first occurrence of each currently available ruleset ID.
  const normalizeRulesetIds = (rulesetIds: Iterable<string>): string[] => {
    const normalizedIds: string[] = []
    const seenIds = new SvelteSet<string>()
    for (const rulesetId of rulesetIds) {
      if (seenIds.has(rulesetId) || !rulesetTitleById[rulesetId]) continue
      seenIds.add(rulesetId)
      normalizedIds.push(rulesetId)
    }
    return normalizedIds
  }

  // Staged selection projected against the rulesets currently available in the ruleset collections.
  const normalizedStagedRulesetIds = $derived(normalizeRulesetIds(stagedRulesetIds))
  // The no-ruleset row is the active choice only while setting a ruleset with nothing staged.
  const isNoRulesetActive = $derived(
    mode === 'set-ruleset' &&
      normalizedStagedRulesetIds.length === 0 &&
      (!hasArchivedSelection || selectionChanged)
  )

  // Side effect: every dialog opening expands collections and initializes independent staging.
  $effect(() => {
    if (open && !wasOpen) {
      collapsedCategoryIds.clear()
      selectionChanged = false
      stagedRulesetIds =
        mode === 'set-ruleset' && !hasArchivedSelection
          ? normalizeRulesetIds((selectedRulesets ?? []).map((ruleset) => ruleset.id)).slice(
              0,
              1
            )
          : []
    }
    wasOpen = open
  })

  // Reports whether one ruleset category is expanded.
  /** Returns whether a ruleset category is expanded. */
  const getCategoryExpanded = (categoryId: string): boolean =>
    !collapsedCategoryIds.has(categoryId)

  // Updates local expansion without changing prompt-tree persistence.
  /** Updates ruleset category expansion without affecting prompt collections. */
  const handleCategoryExpandedChange = (categoryId: string, isExpanded: boolean): void => {
    if (isExpanded) collapsedCategoryIds.delete(categoryId)
    else collapsedCategoryIds.add(categoryId)
  }

  // Filters one category group to usable ruleset drafts.
  const getAvailableEntries = (collection: PromptCollection, categoryId: string | null) =>
    getMarkdownContentCategoryOrder(collection).categories
      .find((group) => group.categoryId === categoryId)
      ?.entries.filter(
        (entry) => entry.kind === 'ruleset' && Boolean(rulesetTitleById[entry.id])
      ) ?? []

  /** Copies with the chosen ruleset, or no rulesets, and closes the selector. */
  const handleSelectAndCopy = (rulesetId: string | null): void => {
    void onselectandcopy(rulesetId === null ? null : [{ id: rulesetId }])
    open = false
  }

  // Copies with the clicked ruleset immediately or replaces the staged single selection.
  const handleRulesetSelect = (rulesetId: string): void => {
    if (mode === 'copy-with-ruleset') {
      handleSelectAndCopy(rulesetId)
      return
    }

    selectionChanged = true
    stagedRulesetIds = [rulesetId]
  }

  // Selects the explicit no-ruleset option, copying immediately only in Copy with Ruleset.
  const handleNoRulesetSelect = (): void => {
    if (mode === 'copy-with-ruleset') {
      handleSelectAndCopy(null)
      return
    }

    selectionChanged = true
    stagedRulesetIds = []
  }

  // Persists the normalized staged selection and closes the full dialog.
  const handleConfirm = (): void => {
    if (hasArchivedSelection && !selectionChanged) {
      open = false
      return
    }
    const rulesets = normalizedStagedRulesetIds.map((id) => ({ id }))
    void onselect(rulesets.length > 0 ? rulesets : null)
    open = false
  }

  /** Copies with the staged choice, or the unchanged hidden archived selection, and closes the full dialog. */
  const handleConfirmAndCopy = (): void => {
    if (hasArchivedSelection && !selectionChanged) {
      void onselectandcopy(selectedRulesets ?? null)
      open = false
      return
    }
    handleSelectAndCopy(normalizedStagedRulesetIds[0] ?? null)
  }

  // Complete virtual row stream including card headers, bordered gutters, and footer caps.
  const virtualItems = $derived.by((): VirtualWindowItem<RulesetDialogRow>[] => {
    const items: VirtualWindowItem<RulesetDialogRow>[] = []

    for (const collection of rulesetCollections) {
      items.push({
        id: `${collection.id}:header`,
        row: {
          kind: 'base-collection-header',
          collection: collection,
          rulesetCount: availableRulesetCountByCollectionId[collection.id]
        }
      })
      items.push({
        id: `${collection.id}:header-spacer`,
        row: { kind: 'base-collection-header-spacer', collectionId: collection.id }
      })

      const uncategorizedEntries = getAvailableEntries(collection, null)
      for (const [entryIndex, entry] of uncategorizedEntries.entries()) {
        items.push({
          id: `${collection.id}:ruleset:${entry.id}`,
          row: {
            kind: 'ruleset',
            collectionId: collection.id,
            rulesetId: entry.id,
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
            id: `${category.id}:ruleset:${entry.id}`,
            row: {
              kind: 'ruleset',
              collectionId: collection.id,
              rulesetId: entry.id,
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
  const rowRegistry = defineVirtualWindowRowRegistry<RulesetDialogRow>({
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
    ruleset: {
      estimateHeight: () => 32,
      snippet: rulesetRow
    },
    'base-collection-footer': {
      estimateHeight: () => 18,
      snippet: baseCollectionFooterRow
    }
  })
</script>

<Dialog
  bind:open
  class="promptRulesetSelectionDialog w-full max-w-[580px]"
  icon={dialogIcon}
  title={dialogTitle}
  subtitle={dialogSubtitle}
  submitText="Set Ruleset"
  submitIcon={Check}
  submitTestId="prompt-ruleset-confirm-button"
  showSubmitButton={mode === 'set-ruleset'}
  onsubmit={handleConfirm}
>
  {#snippet secondaryActions()}
    {#if mode === 'set-ruleset'}
      <Button
        icon={Copy}
        text="Set Ruleset and Copy"
        testId="prompt-ruleset-confirm-and-copy-button"
        onclick={handleConfirmAndCopy}
      />
    {/if}
  {/snippet}
  <!-- Picker rows suppress native text highlighting during double-click selection. -->
  <div class="prompt-ruleset-selection-body select-none" data-mode={mode}>
    <div class="prompt-ruleset-no-ruleset-panel">
      <button
        type="button"
        class="prompt-ruleset-no-ruleset-option"
        data-row-state={isNoRulesetActive ? 'active' : 'idle'}
        aria-pressed={mode === 'set-ruleset' ? isNoRulesetActive : undefined}
        data-testid="prompt-ruleset-option-none"
        onclick={handleNoRulesetSelect}
        ondblclick={mode === 'set-ruleset' ? () => handleSelectAndCopy(null) : undefined}
      >
        <IconCell icon={Ban} variant="standard" class="prompt-ruleset-no-ruleset-icon" />
        <span class="prompt-ruleset-no-ruleset-copy">
          <strong class="text-sm font-semibold">{NO_RULESET_LABEL}</strong>
          <small class="text-xs">Use the {itemLabel} exactly as written</small>
        </span>
        <SelectionIndicator
          control={selectionControl}
          checked={isNoRulesetActive}
          class="prompt-ruleset-no-ruleset-control"
        />
      </button>
    </div>

    <div class="prompt-ruleset-tree-label">
      <span class="text-base">Ruleset Collections</span>
    </div>
    <Separator class="mb-2" />

    <div
      class="prompt-ruleset-selection-tree sidebarPromptTree"
      style={`--ruleset-tree-content-height:${rulesetTreeContentHeightPx}px;`}
    >
      <SvelteVirtualWindow
        items={virtualItems}
        {rowRegistry}
        bind:contentHeightPx={rulesetTreeContentHeightPx}
        leftScrollPaddingPx={0}
        rightScrollPaddingPx={4}
        testId="prompt-ruleset-selection-tree"
        spacerTestId="prompt-ruleset-selection-tree-spacer"
      />
    </div>
  </div>
</Dialog>

{#snippet baseCollectionHeaderRow({ row }: BaseCollectionHeaderRowProps)}
  <div
    class="prompt-ruleset-base-collection-header"
    data-testid={`prompt-ruleset-base-collection-header-${row.collection.id}`}
  >
    <IconCell icon={FolderOpen} variant="standard" class="prompt-ruleset-base-collection-icon" />
    <span class="prompt-ruleset-base-collection-copy">
      <span class="prompt-ruleset-base-collection-name truncate text-sm">{row.collection.displayName}</span>
      <span class="prompt-ruleset-base-collection-count text-xs">{row.rulesetCount} {row.rulesetCount === 1 ? 'ruleset' : 'rulesets'}</span>
    </span>
  </div>
{/snippet}

{#snippet baseCollectionHeaderSpacerRow({ row }: BaseCollectionHeaderSpacerRowProps)}
  <div
    class="prompt-ruleset-base-collection-header-spacer"
    data-testid={`prompt-ruleset-base-collection-header-spacer-${row.collectionId}`}
    aria-hidden="true"
  ></div>
{/snippet}

{#snippet categoryRow({ row }: CategoryRowProps)}
  <div class="prompt-ruleset-base-collection-content-row">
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

{#snippet rulesetRow({ row }: RulesetRowProps)}
  <div class="prompt-ruleset-base-collection-content-row">
    <PromptTreePromptRow
      collectionId={row.collectionId}
      promptId={row.rulesetId}
      promptTitle={rulesetTitleById[row.rulesetId]!}
      isActive={mode === 'set-ruleset' && normalizedStagedRulesetIds.includes(row.rulesetId)}
      isDragging={false}
      isPromptDragActive={false}
      indentCount={row.indentCount}
      isLastRow={row.isLastRow}
      {selectionControl}
      onPromptSelect={(_collectionId, rulesetId) => handleRulesetSelect(rulesetId)}
      onPromptDoubleClick={mode === 'set-ruleset'
        ? (_collectionId, rulesetId) => handleSelectAndCopy(rulesetId)
        : undefined}
    />
  </div>
{/snippet}

{#snippet baseCollectionFooterRow({ row }: BaseCollectionFooterRowProps)}
  <div
    class="prompt-ruleset-base-collection-footer"
    data-testid={`prompt-ruleset-base-collection-footer-${row.collectionId}`}
    aria-hidden="true"
  ></div>
{/snippet}

<style>
  :global(.promptRulesetSelectionDialog) {
    min-height: 0;
  }

  .prompt-ruleset-selection-body {
    min-width: 0;
    padding-top: 14px;
  }

  /* Copy with Ruleset options set and copy immediately, so the dialog keeps the pointer there; Set Ruleset options use
     the arrow because choosing the selected option again does nothing. */
  .prompt-ruleset-selection-body[data-mode='copy-with-ruleset']
    :is(
      .prompt-ruleset-no-ruleset-option,
      :global(.sidebarPromptTreeSettingsButton),
      :global(.sidebarPromptTreeToggleButton)
    ) {
    cursor: pointer;
  }

  .prompt-ruleset-no-ruleset-panel {
    margin-bottom: 15px;
  }

  .prompt-ruleset-no-ruleset-option {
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

  .prompt-ruleset-no-ruleset-option:hover {
    background: var(--ui-neutral-subtle-action-hover-fill);
    color: var(--ui-normal-text);
  }

  /* Choosing the selected option again does nothing, so it keeps the brighter accent fill while hovered. */
  .prompt-ruleset-no-ruleset-option[data-row-state='active'] {
    background: var(--ui-accent-action-hover-fill);
    border-color: var(--ui-accent-muted-border);
    color: var(--ui-normal-text);
  }

  .prompt-ruleset-no-ruleset-option :global(.prompt-ruleset-no-ruleset-icon) {
    color: var(--ui-normal-text);
  }

  .prompt-ruleset-no-ruleset-copy {
    display: flex;
    flex-direction: column;
    min-width: 0;
  }

  .prompt-ruleset-no-ruleset-copy strong {
    color: var(--ui-normal-text);
    font-weight: var(--font-weight-semibold);
  }

  .prompt-ruleset-no-ruleset-copy small {
    color: var(--ui-muted-text);
  }

  .prompt-ruleset-tree-label {
    align-items: flex-end;
    display: flex;
    justify-content: space-between;
    padding: 0 3px 8px;
  }

  .prompt-ruleset-tree-label > span:first-child {
    color: var(--ui-normal-text);
    font-weight: var(--font-weight-semibold);
  }

  .prompt-ruleset-tree-label span:last-child:not(:first-child) {
    color: var(--ui-muted-text);
  }

  .prompt-ruleset-selection-tree {
    height: min(var(--ruleset-tree-content-height), 470px, calc(100vh - 295px));
    width: 100%;
  }

  .prompt-ruleset-base-collection-header {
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

  .prompt-ruleset-base-collection-copy {
    display: grid;
    flex: 1 1 auto;
    gap: 1px;
    min-width: 0;
  }

  .prompt-ruleset-base-collection-name {
    color: var(--ui-normal-text);
    font-weight: var(--font-weight-semibold);
  }

  .prompt-ruleset-base-collection-count {
    color: var(--ui-muted-text);
  }

  .prompt-ruleset-base-collection-header-spacer,
  .prompt-ruleset-base-collection-content-row {
    background: var(--ui-card-solid-surface);
    border-left: 1px solid var(--ui-card-nested-border);
    border-right: 1px solid var(--ui-card-nested-border);
  }

  .prompt-ruleset-base-collection-header-spacer {
    height: 6px;
  }

  .prompt-ruleset-base-collection-content-row {
    height: 32px;
    padding-inline: 5px;
  }

  .prompt-ruleset-base-collection-footer {
    background: var(--ui-card-solid-surface);
    border: 1px solid var(--ui-card-nested-border);
    border-radius: 0 0 var(--cthulhu-ui-radius-card) var(--cthulhu-ui-radius-card);
    border-top: 0;
    height: 8px;
  }
</style>
