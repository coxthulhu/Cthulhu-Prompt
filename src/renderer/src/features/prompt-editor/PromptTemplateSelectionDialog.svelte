<script module lang="ts">
  /** Set Template stages a choice for confirmation; Copy with Template sets and copies the clicked choice. */
  export type TemplateDialogMode = 'set-template' | 'copy-with-template'
</script>

<script lang="ts">
  import { getWorkspaceCollectionEntries } from '@shared/domain/workspace/Project'
  import { PromptTemplateStatus } from '@shared/domain/prompt-template/PromptTemplate'
  import { NO_TEMPLATE_LABEL } from '@renderer/common/emptyStateText'
  import { getLiveCollectionsContext } from '@renderer/app/liveCollectionsContext'
  import { SvelteSet } from 'svelte/reactivity'
  import { Ban, Check, Copy, FolderOpen, Layers } from '@lucide/svelte'
  import Button from '@renderer/common/cthulhu-ui/buttons/Button.svelte'
  import Dialog from '@renderer/common/cthulhu-ui/dialogs/Dialog.svelte'
  import CopyLayersIcon from '@renderer/common/icons/CopyLayersIcon.svelte'
  import IconCell from '@renderer/common/cthulhu-ui/layout/IconCell.svelte'
  import Separator from '@renderer/common/cthulhu-ui/layout/Separator.svelte'
  import SelectionIndicator from '@renderer/common/cthulhu-ui/forms/SelectionIndicator.svelte'
  import { type PromptTemplateReference } from '@shared/domain/prompt/Prompt'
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
  import { hasPromptTextToken } from './promptTemplatingEngine'
  import { getMarkdownContentCategoryOrder } from '@shared/domain/markdown-content/MarkdownContent'

  // Virtual rows used to render complete collection cards and their category entries.
  type TemplateDialogRow =
    | {
        kind: 'base-collection-header'
        collection: PromptCollection
        templateCount: number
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
        kind: 'template'
        collectionId: string
        templateId: string
        indentCount: number
        isLastRow: boolean
      }
    | {
        kind: 'base-collection-footer'
        collectionId: string
      }

  // Props received by a virtualized base-collection header snippet.
  type BaseCollectionHeaderRowProps = VirtualWindowRowComponentProps<
    Extract<TemplateDialogRow, { kind: 'base-collection-header' }>
  >

  // Props received by the spacing row between a base-collection header and its content.
  type BaseCollectionHeaderSpacerRowProps = VirtualWindowRowComponentProps<
    Extract<TemplateDialogRow, { kind: 'base-collection-header-spacer' }>
  >

  // Props received by a virtualized category snippet.
  type CategoryRowProps = VirtualWindowRowComponentProps<
    Extract<TemplateDialogRow, { kind: 'category' }>
  >

  // Props received by a virtualized template-option snippet.
  type TemplateRowProps = VirtualWindowRowComponentProps<
    Extract<TemplateDialogRow, { kind: 'template' }>
  >

  // Props received by a virtualized base-collection footer snippet.
  type BaseCollectionFooterRowProps = VirtualWindowRowComponentProps<
    Extract<TemplateDialogRow, { kind: 'base-collection-footer' }>
  >

  // Public inputs and ordered-selection callback for the two dialog variants.
  type Props = {
    open?: boolean
    workspaceId: string | null
    /** Identifies the item being copied in the picker instructions. */
    itemLabel: 'task' | 'routine'
    selectedTemplates?: PromptTemplateReference[] | null
    mode?: TemplateDialogMode
    onselect: (templates: PromptTemplateReference[] | null) => void | Promise<void>
    /** Applies a choice and copies the composed prompt from either dialog mode. */
    onselectandcopy: (templates: PromptTemplateReference[] | null) => void | Promise<void>
  }

  let {
    open = $bindable(false),
    workspaceId,
    itemLabel,
    selectedTemplates,
    mode = 'set-template',
    onselect,
    onselectandcopy
  }: Props = $props()

  /** App-lifetime live queries, so mounting this component subscribes to nothing new. */
  const liveCollections = getLiveCollectionsContext()
  // Reactive workspaces determine which template collections appear in the dialog.
  const workspaceQuery = liveCollections.workspaces
  // Reactive collections provide the complete template-category hierarchy.
  const promptCollectionQuery = liveCollections.promptCollections
  // Reactive authoritative templates keep picker titles and token eligibility current.
  const promptTemplateQuery = liveCollections.promptTemplates
  // Reactive category metadata supplies category rows inside each template collection.
  const categoryQuery = liveCollections.categories
  // Collection expansion is local to one opening of the dialog.
  /** Category IDs collapsed within the template picker. */
  const collapsedCategoryIds = new SvelteSet<string>()
  // Ordered available IDs stage full-dialog edits until confirmation.
  let stagedTemplateIds = $state<string[]>([])
  // Tracks the opening edge so staging is initialized exactly once per opening.
  let wasOpen = $state(false)
  /** Distinguishes confirming an existing hidden selection from choosing a replacement. */
  let selectionChanged = $state(false)
  /** Archived references retained invisibly until an explicit choice replaces them. */
  const hasArchivedSelection = $derived((selectedTemplates ?? []).some((reference) =>
    promptTemplateQuery.data.some((template) => template.id === reference.id && template.status === PromptTemplateStatus.Archived)))
  // Calculated virtual row extent lets short template collections size the dialog to their content.
  let templateTreeContentHeightPx = $state(0)

  // Workspace currently supplying the template collections.
  const selectedWorkspace = $derived(
    workspaceQuery.data.find((workspace) => workspace.id === workspaceId) ?? null
  )
  // Constant-time collection lookup used while flattening the hierarchy into rows.
  const promptCollectionById = $derived.by(() =>
    Object.fromEntries(promptCollectionQuery.data.map((collection) => [collection.id, collection]))
  )
  // Constant-time category lookup resolves CategoryOrder groups into display rows.
  const categoryById = $derived.by(() =>
    Object.fromEntries(categoryQuery.data.map((category) => [category.id, category]))
  )
  // Titles for templates that can actually wrap prompt text.
  const templateTitleById = $derived.by(() =>
    Object.fromEntries(
      promptTemplateQuery.data.flatMap((template) =>
        template.status !== PromptTemplateStatus.Archived && template.loadingState === 'full' && hasPromptTextToken(template.templateText)
          ? [[template.id, getPromptDisplayTitle(template)] as const]
          : []
      )
    )
  )
  // Recursive usable-template totals drive both collection visibility and header summaries.
  const availableTemplateCountByCollectionId = $derived.by(() => {
    const counts: Record<string, number> = {}

    const countAvailableTemplates = (collection: PromptCollection): number => {
      if (counts[collection.id] !== undefined) return counts[collection.id]

      const count = getMarkdownContentCategoryOrder(collection).categories
        .flatMap((group) => group.entries)
        .reduce(
          (total, entry) =>
            total + (entry.kind === 'template' && templateTitleById[entry.id] ? 1 : 0),
          0
        )
      counts[collection.id] = count
      return count
    }

    for (const collection of promptCollectionQuery.data) {
      if (collection.kind === 'template') countAvailableTemplates(collection)
    }
    return counts
  })
  // template collections with usable descendants retain workspace ordering.
  const templateCollections = $derived.by(() =>
    (selectedWorkspace ? getWorkspaceCollectionEntries(selectedWorkspace) : []).flatMap((entry) => {
      const collection = promptCollectionById[entry.id]
      return collection?.kind === 'template' && availableTemplateCountByCollectionId[collection.id] > 0
        ? [collection]
        : []
    })
  )
  // Dialog icon matches the editor button that opened it.
  const dialogIcon = $derived(mode === 'copy-with-template' ? CopyLayersIcon : Layers)
  // Title used for display and the accessible dialog name.
  const dialogTitle = $derived(mode === 'copy-with-template' ? 'Copy with Template' : 'Set Template')
  // Subtitle explains whether selection is staged or immediate.
  const dialogSubtitle = $derived(
    mode === 'copy-with-template'
      ? `Click a template to set it and copy this ${itemLabel}.`
      : `Choose one template, or use the ${itemLabel} exactly as written. Double-click an option to set it and copy the ${itemLabel}.`
  )
  // Shared row control switches from single-choice markers to copy glyphs in Copy with Template.
  const selectionControl = $derived(mode === 'copy-with-template' ? 'copy' : 'radio')

  // Keeps only the first occurrence of each currently available template ID.
  const normalizeTemplateIds = (templateIds: Iterable<string>): string[] => {
    const normalizedIds: string[] = []
    const seenIds = new SvelteSet<string>()
    for (const templateId of templateIds) {
      if (seenIds.has(templateId) || !templateTitleById[templateId]) continue
      seenIds.add(templateId)
      normalizedIds.push(templateId)
    }
    return normalizedIds
  }

  // Staged selection projected against the templates currently available in the template collections.
  const normalizedStagedTemplateIds = $derived(normalizeTemplateIds(stagedTemplateIds))
  // The no-template row is the active choice only while setting a template with nothing staged.
  const isNoTemplateActive = $derived(
    mode === 'set-template' &&
      normalizedStagedTemplateIds.length === 0 &&
      (!hasArchivedSelection || selectionChanged)
  )

  // Side effect: every dialog opening expands collections and initializes independent staging.
  $effect(() => {
    if (open && !wasOpen) {
      collapsedCategoryIds.clear()
      selectionChanged = false
      stagedTemplateIds =
        mode === 'set-template' && !hasArchivedSelection
          ? normalizeTemplateIds((selectedTemplates ?? []).map((template) => template.id)).slice(
              0,
              1
            )
          : []
    }
    wasOpen = open
  })

  // Reports whether one template category is expanded.
  /** Returns whether a template category is expanded. */
  const getCategoryExpanded = (categoryId: string): boolean =>
    !collapsedCategoryIds.has(categoryId)

  // Updates local expansion without changing prompt-tree persistence.
  /** Updates template category expansion without affecting prompt collections. */
  const handleCategoryExpandedChange = (categoryId: string, isExpanded: boolean): void => {
    if (isExpanded) collapsedCategoryIds.delete(categoryId)
    else collapsedCategoryIds.add(categoryId)
  }

  // Filters one category group to usable template drafts.
  const getAvailableEntries = (collection: PromptCollection, categoryId: string | null) =>
    getMarkdownContentCategoryOrder(collection).categories
      .find((group) => group.categoryId === categoryId)
      ?.entries.filter(
        (entry) => entry.kind === 'template' && Boolean(templateTitleById[entry.id])
      ) ?? []

  /** Copies with the chosen template, or no template, and closes the selector. */
  const handleSelectAndCopy = (templateId: string | null): void => {
    void onselectandcopy(templateId === null ? null : [{ id: templateId }])
    open = false
  }

  // Copies with the clicked template immediately or replaces the staged single selection.
  const handleTemplateSelect = (templateId: string): void => {
    if (mode === 'copy-with-template') {
      handleSelectAndCopy(templateId)
      return
    }

    selectionChanged = true
    stagedTemplateIds = [templateId]
  }

  // Selects the explicit no-template option, copying immediately only in Copy with Template.
  const handleNoTemplateSelect = (): void => {
    if (mode === 'copy-with-template') {
      handleSelectAndCopy(null)
      return
    }

    selectionChanged = true
    stagedTemplateIds = []
  }

  // Persists the normalized staged selection and closes the full dialog.
  const handleConfirm = (): void => {
    if (hasArchivedSelection && !selectionChanged) {
      open = false
      return
    }
    const templates = normalizedStagedTemplateIds.map((id) => ({ id }))
    void onselect(templates.length > 0 ? templates : null)
    open = false
  }

  /** Copies with the staged choice, or the unchanged hidden archived selection, and closes the full dialog. */
  const handleConfirmAndCopy = (): void => {
    if (hasArchivedSelection && !selectionChanged) {
      void onselectandcopy(selectedTemplates ?? null)
      open = false
      return
    }
    handleSelectAndCopy(normalizedStagedTemplateIds[0] ?? null)
  }

  // Complete virtual row stream including card headers, bordered gutters, and footer caps.
  const virtualItems = $derived.by((): VirtualWindowItem<TemplateDialogRow>[] => {
    const items: VirtualWindowItem<TemplateDialogRow>[] = []

    for (const collection of templateCollections) {
      items.push({
        id: `${collection.id}:header`,
        row: {
          kind: 'base-collection-header',
          collection: collection,
          templateCount: availableTemplateCountByCollectionId[collection.id]
        }
      })
      items.push({
        id: `${collection.id}:header-spacer`,
        row: { kind: 'base-collection-header-spacer', collectionId: collection.id }
      })

      const uncategorizedEntries = getAvailableEntries(collection, null)
      for (const [entryIndex, entry] of uncategorizedEntries.entries()) {
        items.push({
          id: `${collection.id}:template:${entry.id}`,
          row: {
            kind: 'template',
            collectionId: collection.id,
            templateId: entry.id,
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
            id: `${category.id}:template:${entry.id}`,
            row: {
              kind: 'template',
              collectionId: collection.id,
              templateId: entry.id,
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
  const rowRegistry = defineVirtualWindowRowRegistry<TemplateDialogRow>({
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
    template: {
      estimateHeight: () => 32,
      snippet: templateRow
    },
    'base-collection-footer': {
      estimateHeight: () => 18,
      snippet: baseCollectionFooterRow
    }
  })
</script>

<Dialog
  bind:open
  class="promptTemplateSelectionDialog w-full max-w-[580px]"
  icon={dialogIcon}
  title={dialogTitle}
  subtitle={dialogSubtitle}
  submitText="Set Template"
  submitIcon={Check}
  submitTestId="prompt-template-confirm-button"
  showSubmitButton={mode === 'set-template'}
  onsubmit={handleConfirm}
>
  {#snippet secondaryActions()}
    {#if mode === 'set-template'}
      <Button
        icon={Copy}
        text="Set Template and Copy"
        testId="prompt-template-confirm-and-copy-button"
        onclick={handleConfirmAndCopy}
      />
    {/if}
  {/snippet}
  <!-- Picker rows suppress native text highlighting during double-click selection. -->
  <div class="prompt-template-selection-body select-none" data-mode={mode}>
    <div class="prompt-template-no-template-panel">
      <button
        type="button"
        class="prompt-template-no-template-option"
        data-row-state={isNoTemplateActive ? 'active' : 'idle'}
        aria-pressed={mode === 'set-template' ? isNoTemplateActive : undefined}
        data-testid="prompt-template-option-none"
        onclick={handleNoTemplateSelect}
        ondblclick={mode === 'set-template' ? () => handleSelectAndCopy(null) : undefined}
      >
        <IconCell icon={Ban} variant="standard" class="prompt-template-no-template-icon" />
        <span class="prompt-template-no-template-copy">
          <strong class="text-sm font-semibold">{NO_TEMPLATE_LABEL}</strong>
          <small class="text-xs">Use the {itemLabel} exactly as written</small>
        </span>
        <SelectionIndicator
          control={selectionControl}
          checked={isNoTemplateActive}
          class="prompt-template-no-template-control"
        />
      </button>
    </div>

    <div class="prompt-template-tree-label">
      <span class="text-base">Template Collections</span>
    </div>
    <Separator class="mb-2" />

    <div
      class="prompt-template-selection-tree sidebarPromptTree"
      style={`--template-tree-content-height:${templateTreeContentHeightPx}px;`}
    >
      <SvelteVirtualWindow
        items={virtualItems}
        {rowRegistry}
        bind:contentHeightPx={templateTreeContentHeightPx}
        leftScrollPaddingPx={0}
        rightScrollPaddingPx={4}
        testId="prompt-template-selection-tree"
        spacerTestId="prompt-template-selection-tree-spacer"
      />
    </div>
  </div>
</Dialog>

{#snippet baseCollectionHeaderRow({ row }: BaseCollectionHeaderRowProps)}
  <div
    class="prompt-template-base-collection-header"
    data-testid={`prompt-template-base-collection-header-${row.collection.id}`}
  >
    <IconCell icon={FolderOpen} variant="standard" class="prompt-template-base-collection-icon" />
    <span class="prompt-template-base-collection-copy">
      <span class="prompt-template-base-collection-name truncate text-sm">{row.collection.displayName}</span>
      <span class="prompt-template-base-collection-count text-xs">{row.templateCount} {row.templateCount === 1 ? 'template' : 'templates'}</span>
    </span>
  </div>
{/snippet}

{#snippet baseCollectionHeaderSpacerRow({ row }: BaseCollectionHeaderSpacerRowProps)}
  <div
    class="prompt-template-base-collection-header-spacer"
    data-testid={`prompt-template-base-collection-header-spacer-${row.collectionId}`}
    aria-hidden="true"
  ></div>
{/snippet}

{#snippet categoryRow({ row }: CategoryRowProps)}
  <div class="prompt-template-base-collection-content-row">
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

{#snippet templateRow({ row }: TemplateRowProps)}
  <div class="prompt-template-base-collection-content-row">
    <PromptTreePromptRow
      collectionId={row.collectionId}
      promptId={row.templateId}
      promptTitle={templateTitleById[row.templateId]!}
      isActive={mode === 'set-template' && normalizedStagedTemplateIds.includes(row.templateId)}
      isDragging={false}
      isPromptDragActive={false}
      indentCount={row.indentCount}
      isLastRow={row.isLastRow}
      {selectionControl}
      onPromptSelect={(_collectionId, templateId) => handleTemplateSelect(templateId)}
      onPromptDoubleClick={mode === 'set-template'
        ? (_collectionId, templateId) => handleSelectAndCopy(templateId)
        : undefined}
    />
  </div>
{/snippet}

{#snippet baseCollectionFooterRow({ row }: BaseCollectionFooterRowProps)}
  <div
    class="prompt-template-base-collection-footer"
    data-testid={`prompt-template-base-collection-footer-${row.collectionId}`}
    aria-hidden="true"
  ></div>
{/snippet}

<style>
  :global(.promptTemplateSelectionDialog) {
    min-height: 0;
  }

  .prompt-template-selection-body {
    min-width: 0;
    padding-top: 14px;
  }

  /* Copy with Template options set and copy immediately, so the dialog keeps the pointer there; Set Template options use
     the arrow because choosing the selected option again does nothing. */
  .prompt-template-selection-body[data-mode='copy-with-template']
    :is(
      .prompt-template-no-template-option,
      :global(.sidebarPromptTreeSettingsButton),
      :global(.sidebarPromptTreeToggleButton)
    ) {
    cursor: pointer;
  }

  .prompt-template-no-template-panel {
    margin-bottom: 15px;
  }

  .prompt-template-no-template-option {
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

  .prompt-template-no-template-option:hover {
    background: var(--ui-neutral-subtle-action-hover-fill);
    color: var(--ui-normal-text);
  }

  /* Choosing the selected option again does nothing, so it keeps the brighter accent fill while hovered. */
  .prompt-template-no-template-option[data-row-state='active'] {
    background: var(--ui-accent-action-hover-fill);
    border-color: var(--ui-accent-muted-border);
    color: var(--ui-normal-text);
  }

  .prompt-template-no-template-option :global(.prompt-template-no-template-icon) {
    color: var(--ui-normal-text);
  }

  .prompt-template-no-template-copy {
    display: flex;
    flex-direction: column;
    min-width: 0;
  }

  .prompt-template-no-template-copy strong {
    color: var(--ui-normal-text);
    font-weight: var(--font-weight-semibold);
  }

  .prompt-template-no-template-copy small {
    color: var(--ui-muted-text);
  }

  .prompt-template-tree-label {
    align-items: flex-end;
    display: flex;
    justify-content: space-between;
    padding: 0 3px 8px;
  }

  .prompt-template-tree-label > span:first-child {
    color: var(--ui-normal-text);
    font-weight: var(--font-weight-semibold);
  }

  .prompt-template-tree-label span:last-child:not(:first-child) {
    color: var(--ui-muted-text);
  }

  .prompt-template-selection-tree {
    height: min(var(--template-tree-content-height), 470px, calc(100vh - 295px));
    width: 100%;
  }

  .prompt-template-base-collection-header {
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

  .prompt-template-base-collection-copy {
    display: grid;
    flex: 1 1 auto;
    gap: 1px;
    min-width: 0;
  }

  .prompt-template-base-collection-name {
    color: var(--ui-normal-text);
    font-weight: var(--font-weight-semibold);
  }

  .prompt-template-base-collection-count {
    color: var(--ui-muted-text);
  }

  .prompt-template-base-collection-header-spacer,
  .prompt-template-base-collection-content-row {
    background: var(--ui-card-solid-surface);
    border-left: 1px solid var(--ui-card-nested-border);
    border-right: 1px solid var(--ui-card-nested-border);
  }

  .prompt-template-base-collection-header-spacer {
    height: 6px;
  }

  .prompt-template-base-collection-content-row {
    height: 32px;
    padding-inline: 5px;
  }

  .prompt-template-base-collection-footer {
    background: var(--ui-card-solid-surface);
    border: 1px solid var(--ui-card-nested-border);
    border-radius: 0 0 var(--cthulhu-ui-radius-card) var(--cthulhu-ui-radius-card);
    border-top: 0;
    height: 8px;
  }
</style>
