<script lang="ts">
  import type { Snippet } from 'svelte'
  import type { LucideIcon } from '@lucide/svelte'
  import { mergeClasses } from '@renderer/common/cthulhu-ui/mergeClasses'
  import IconCell from '@renderer/common/cthulhu-ui/layout/IconCell.svelte'
  import Subtitle, { type SubtitleVariant } from '@renderer/common/cthulhu-ui/layout/Subtitle.svelte'
  import Title from '@renderer/common/cthulhu-ui/layout/Title.svelte'
  import TitleSubtitleStack from '@renderer/common/cthulhu-ui/layout/TitleSubtitleStack.svelte'

  export type RowTrailingLayout = 'single' | 'grouped'

  type Props = {
    variant?: 'default' | 'dialog-heading' | 'library'
    icon?: LucideIcon
    label: string
    detail?: string
    /** Use 'path' when the detail is a file path. */
    detailVariant?: SubtitleVariant
    wrapDetail?: boolean
    detailExtra?: Snippet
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
    label,
    detail,
    detailVariant = 'default',
    wrapDetail = false,
    detailExtra,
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
</script>

<div
  class={mergeClasses('cthulhuUiRow', className)}
  data-variant={variant}
  data-trailing={trailing ? 'true' : 'false'}
  data-trailing-layout={trailingLayout}
  data-testid={testId}
>
  {#if Icon}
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
      variant={variant === 'library' ? 'library' : variant === 'dialog-heading' ? 'dialog' : 'row'}
      tooltip={labelTitle}
      data-testid={labelTestId}
    />
  {/snippet}

  <TitleSubtitleStack>
    {#if labelNote || labelAction}
      <div class="cthulhuUiRowLabelLine">
        {@render rowTitle()}
        {#if labelNote}
          <span class="cthulhuUiRowLabelNote text-sm tabular-nums">{labelNote}</span>
        {/if}
        {@render labelAction?.()}
      </div>
    {:else}
      {@render rowTitle()}
    {/if}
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
