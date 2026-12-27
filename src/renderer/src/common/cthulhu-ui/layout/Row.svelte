<script lang="ts">
  import type { Snippet } from 'svelte'
  import type { LucideIcon } from '@lucide/svelte'
  import { mergeClasses } from '@renderer/common/cthulhu-ui/mergeClasses'
  import IconCell from '@renderer/common/cthulhu-ui/layout/IconCell.svelte'
  import StatusIndicator from '@renderer/common/cthulhu-ui/layout/StatusIndicator.svelte'
  import Subtitle, { type SubtitleVariant } from '@renderer/common/cthulhu-ui/layout/Subtitle.svelte'
  import Title, { type TitleVariant } from '@renderer/common/cthulhu-ui/layout/Title.svelte'
  import TitleSubtitleStack from '@renderer/common/cthulhu-ui/layout/TitleSubtitleStack.svelte'
  import Spinner from '@renderer/common/cthulhu-ui/loading/Spinner.svelte'

  export type RowTrailingLayout = 'single' | 'grouped'

  type Props = {
    /** 'card-header' is the tinted strip across the top of a card surface. */
    variant?: 'default' | 'card-header' | 'dialog-heading' | 'library'
    icon?: LucideIcon
    /** Shown in place of the icon, such as a LogoCell. */
    leading?: Snippet
    label: string
    detail?: string
    /** Use 'path' when the detail is a file path. */
    detailVariant?: SubtitleVariant
    wrapDetail?: boolean
    detailExtra?: Snippet
    /** Shown with a spinner in place of the label note and details, which keep their space until they load. */
    loadingText?: string
    /** Short muted text, such as a version or count, that follows the label on its baseline. */
    labelNote?: string
    /** Inline action, such as a rename pencil, that follows the label and its note on their baseline. */
    labelAction?: Snippet
    trailing?: Snippet
    trailingLayout?: RowTrailingLayout
    class?: string
    iconClass?: string
    iconTestId?: string
    detailTestId?: string
    detailTitle?: string
    labelTitle?: string
    labelTestId?: string
    testId?: string
  }

  let {
    variant = 'default',
    icon: Icon,
    leading,
    label,
    detail,
    detailVariant = 'default',
    wrapDetail = false,
    detailExtra,
    loadingText,
    labelNote,
    labelAction,
    trailing,
    trailingLayout = 'single',
    class: className,
    iconClass,
    iconTestId,
    detailTestId,
    detailTitle,
    labelTitle,
    labelTestId,
    testId
  }: Props = $props()

  const titleVariants: Record<NonNullable<Props['variant']>, TitleVariant> = {
    default: 'row',
    'card-header': 'card',
    'dialog-heading': 'dialog',
    library: 'library'
  }
</script>

<div
  class={mergeClasses('cthulhuUiRow', className)}
  data-variant={variant}
  data-trailing={trailing ? 'true' : 'false'}
  data-trailing-layout={trailingLayout}
  data-testid={testId}
>
  {#if leading}
    {@render leading()}
  {:else if Icon}
    <IconCell
      icon={Icon}
      {iconClass}
      variant={variant === 'library' ? 'large' : variant === 'dialog-heading' ? 'title' : 'standard'}
      data-testid={iconTestId}
    />
  {/if}

  {#snippet rowTitle()}
    <Title
      title={label}
      variant={titleVariants[variant]}
      tooltip={labelTitle}
      data-testid={labelTestId}
    />
  {/snippet}

  {#snippet details()}
    {#if detail}
      <Subtitle
        text={detail}
        variant={detailVariant}
        wrap={wrapDetail}
        title={detailTitle}
        data-testid={detailTestId}
      />
    {/if}
    {#if detailExtra}
      <span class="cthulhuUiRowDetailExtra text-sm">
        {@render detailExtra()}
      </span>
    {/if}
  {/snippet}

  <TitleSubtitleStack>
    {#if (labelNote && !loadingText) || labelAction}
      <div class="cthulhuUiRowLabelLine">
        {@render rowTitle()}
        {#if labelNote && !loadingText}
          <span class="cthulhuUiRowLabelNote text-sm tabular-nums">{labelNote}</span>
        {/if}
        {@render labelAction?.()}
      </div>
    {:else}
      {@render rowTitle()}
    {/if}
    {#if loadingText}
      <div class="cthulhuUiRowLoading">
        <StatusIndicator text={loadingText} size="large" icon={Spinner} />
        <TitleSubtitleStack class="cthulhuUiRowLoadingDetails">
          {@render details()}
        </TitleSubtitleStack>
      </div>
    {:else}
      {@render details()}
    {/if}
  </TitleSubtitleStack>

  {#if trailing}
    <span class="cthulhuUiRowTrailing">
      {@render trailing()}
    </span>
  {/if}
</div>

<style>
  .cthulhuUiRow {
    align-items: center;
    border-radius: var(--cthulhu-ui-radius-card);
    color: var(--ui-normal-text);
    column-gap: 12px;
    display: flex;
    min-width: 0;
    row-gap: 8px;
    text-align: left;
    width: 100%;
  }

  .cthulhuUiRow[data-variant='dialog-heading'] .cthulhuUiRowTrailing {
    align-self: flex-start;
  }

  /* The top corners fit inside the card surface's 1px border. */
  .cthulhuUiRow[data-variant='card-header'] {
    background: var(--ui-neutral-subtle-action-hover-fill);
    border-radius: calc(var(--cthulhu-ui-radius-card) - 1px) calc(var(--cthulhu-ui-radius-card) - 1px) 0 0;
    flex-wrap: wrap;
    row-gap: 12px;
  }

  /* Move the trailing controls to their own line before the title gets narrower than this. */
  .cthulhuUiRow[data-variant='card-header'] > :global(.cthulhuUiTitleSubtitleStack) {
    flex-basis: 0;
    min-width: 180px;
  }

  .cthulhuUiRow[data-variant='card-header'] .cthulhuUiRowTrailing {
    flex-shrink: 1;
    flex-wrap: wrap;
    margin-left: auto;
  }

  .cthulhuUiRowLabelLine {
    /* Matches PageHeader's title action placement so the action follows a truncating label. */
    align-items: baseline;
    display: flex;
    gap: 11px;
    min-width: 0;
  }

  .cthulhuUiRowLabelNote {
    color: var(--ui-muted-text);
    flex: 0 0 auto;
    font-weight: var(--font-weight-normal);
    white-space: nowrap;
  }

  .cthulhuUiRowDetailExtra {
    color: var(--ui-secondary-text);
    display: block;
    font-weight: var(--font-weight-normal);
    overflow-wrap: anywhere;
    white-space: normal;
  }

  /* The hidden details hold the row's height, so it stays put when they appear. */
  .cthulhuUiRowLoading {
    align-items: center;
    display: grid;
    min-width: 0;
  }

  .cthulhuUiRowLoading > :global(*) {
    grid-area: 1 / 1;
  }

  .cthulhuUiRowLoading > :global(.cthulhuUiRowLoadingDetails) {
    visibility: hidden;
  }

  .cthulhuUiRowTrailing {
    align-items: center;
    display: flex;
    flex: 0 0 auto;
    justify-content: flex-end;
    min-width: 0;
  }

  .cthulhuUiRow[data-trailing-layout='grouped'] .cthulhuUiRowTrailing {
    gap: 8px;
  }

  @media (max-width: 720px) {
    .cthulhuUiRow[data-trailing='true'][data-trailing-layout='grouped'] {
      align-items: flex-start;
      flex-wrap: wrap;
    }

    .cthulhuUiRow[data-trailing-layout='grouped'] .cthulhuUiRowTrailing {
      flex-basis: calc(100% - 46px);
      justify-content: flex-start;
      margin-left: 46px;
      max-width: calc(100% - 46px);
    }
  }
</style>
