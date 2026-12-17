<script module lang="ts">
  import type { PromptCollectionKind } from '@shared/domain/prompt-collection/PromptCollection'

  /** A category or open entry that can be revealed in the collection. */
  type ToolbarLink = { label: string; onclick: () => void }

  /** Path and actions supplied by the mounted collection or single-prompt screen. */
  export type CollectionToolbar = {
    projectName?: string
    collectionName: string
    kind: PromptCollectionKind
    status: string
    onOverview: () => void
    category?: ToolbarLink
    prompt?: ToolbarLink & { onReturn: () => void }
    findLabel: string
    onFind: () => void
  }
</script>

<script lang="ts">
  import { ArrowLeft, ArrowRight, Search, Settings, X, type LucideIcon } from '@lucide/svelte'
  import IconButton from '@renderer/common/cthulhu-ui/buttons/IconButton.svelte'
  import { collectionIcons } from '@renderer/features/prompt-collections/collectionIcons'
  import { screens } from './screens'
  import type { WorkTabHistory } from './WorkTabHistory.svelte.ts'

  /** Full-width navigation row shared by Settings and work tabs, even with the sidebar collapsed. */
  let { isSettings, onShowAll, collection, history, onNavigate }: {
    /** Only work tabs own a navigation history. */
    history?: WorkTabHistory
    /** Moves one visit in the chosen direction. */
    onNavigate: (direction: -1 | 1) => void
    /** Settings replaces the work tab path with a single label. */
    isSettings: boolean
    /** Returns the owning tab to All Projects, available even while its collection loads. */
    onShowAll?: () => void
    /** Screen-specific links and Find become available when the content is ready. */
    collection?: CollectionToolbar
  } = $props()
</script>

<!-- Only labels shrink, leaving the collection icon and path actions intact. -->
{#snippet link(testId: string, label: string, onclick: () => void, highlighted: boolean, Icon?: LucideIcon)}
  <button
    type="button"
    data-testid={testId}
    class="toolbarSegment flex cursor-pointer items-center gap-2 transition-colors duration-[var(--ui-animation-duration-standard)]"
    class:min-w-6={Icon}
    class:min-w-0={!Icon}
    class:highlighted
    {onclick}
  >
    {#if Icon}
      <Icon size={16} class="shrink-0" aria-hidden="true" />
    {/if}
    <span class="truncate">{label}</span>
  </button>
{/snippet}

<!-- The slashes separate locations visually without being read as part of their names. -->
{#snippet slash()}
  <span class="toolbarSlash mx-1 shrink-0 px-2" aria-hidden="true">/</span>
{/snippet}

<header class="appToolbar sidebarSurface flex h-9 shrink-0 items-center pl-1 pr-6 select-none" data-testid="app-toolbar">
  <!-- Each target adds 4px on each side, leaving 8px between visible buttons and 40px before the path. -->
  <IconButton icon={ArrowLeft} iconSize={20} label="Back" title="Back (Alt + Left)" size="compact" hitWidth={36} hitHeight="full" borderless disabled={!history?.canGoBack} onclick={() => onNavigate(-1)} />
  <IconButton icon={ArrowRight} iconSize={20} label="Forward" title="Forward (Alt + Right)" size="compact" hitWidth={36} hitHeight="full" borderless disabled={!history?.canGoForward} onclick={() => onNavigate(1)} />

  <nav aria-label="Breadcrumb" class="ml-9 flex min-w-0 items-center text-sm font-semibold">
    {#if isSettings}
      <span class="toolbarSegment highlighted flex items-center gap-2" data-testid="toolbar-settings">
        <Settings size={16} aria-hidden="true" />
        {screens.settings.label}
      </span>
    {:else if onShowAll}
      {@render link('toolbar-all-projects', 'All Projects', onShowAll, false)}
      {#if collection}
        {#if collection.projectName}
          {@render slash()}
          <span class="toolbarSegment truncate" data-testid="prompt-collection-header-project">{collection.projectName}</span>
        {/if}
        {@render slash()}
        {@render link('prompt-collection-header-collection', collection.collectionName, collection.onOverview, !collection.prompt, collectionIcons[collection.kind])}
        {@render slash()}
        {@render link('prompt-collection-header-section', collection.status, collection.onOverview, !collection.prompt)}
        {#if collection.category}
          {@render slash()}
          {@render link('prompt-collection-header-category', collection.category.label, collection.category.onclick, !collection.prompt)}
        {/if}
        {#if collection.prompt}
          {@render slash()}
          {@render link('prompt-collection-header-prompt', collection.prompt.label, collection.prompt.onclick, true)}
          <IconButton
            icon={X}
            iconSize={18}
            label="Return to collection view"
            title="Return to collection view"
            class="ml-1"
            size="compact"
            baseVariant="muted"
            hoverVariant="glyph"
            textBaseline
            testId="single-prompt-return-button"
            onclick={collection.prompt.onReturn}
          />
        {/if}
      {/if}
    {:else}
      <span class="toolbarSegment highlighted" data-testid="toolbar-all-projects">All Projects</span>
    {/if}
  </nav>

  {#if collection}
    <div class="ml-auto shrink-0 pl-3">
      <IconButton
        icon={Search}
        label={collection.findLabel}
        title={collection.findLabel}
        size="compact"
        borderless
        testId="prompt-collection-find-button"
        onclick={collection.onFind}
      />
    </div>
  {/if}
</header>

<style>
  .appToolbar {
    position: relative;
    z-index: var(--z-chrome);
    border-bottom: 1px solid var(--ui-neutral-muted-border);
  }

  .toolbarSegment:first-child {
    flex-shrink: 0;
  }

  .toolbarSegment {
    color: var(--ui-muted-text);
  }

  .toolbarSegment.highlighted,
  button.toolbarSegment:is(:hover, :focus-visible) {
    color: var(--ui-hoverable-text);
  }

  button.toolbarSegment.highlighted:is(:hover, :focus-visible) {
    color: var(--ui-normal-text);
  }

  .toolbarSlash {
    color: var(--ui-neutral-emphasis-border);
  }
</style>
