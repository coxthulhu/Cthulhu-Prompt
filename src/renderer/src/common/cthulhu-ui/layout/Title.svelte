<script lang="ts">
  import type { HTMLAttributes } from 'svelte/elements'
  import { mergeClasses } from '@renderer/common/cthulhu-ui/mergeClasses'

  /** Text size and treatment of a title. */
  export type TitleVariant = 'page' | 'small' | 'card' | 'dialog' | 'row' | 'library'

  const textClasses: Record<TitleVariant, string> = {
    page: 'text-3xl leading-9',
    small: 'text-sm',
    card: 'text-lg',
    dialog: 'text-lg',
    row: 'text-base',
    library: 'text-2xl leading-8'
  }

  type Props = HTMLAttributes<HTMLDivElement> & {
    title: string
    tooltip?: string
    variant?: TitleVariant
  }

  let { title, tooltip, variant = 'page', class: className, ...restProps }: Props = $props()
</script>

<div class={mergeClasses('cthulhuUiTitle', textClasses[variant], className)} data-variant={variant} title={tooltip} {...restProps}>
  {title}
</div>

<style>
  .cthulhuUiTitle {
    font-weight: var(--font-weight-semibold);
  }

  .cthulhuUiTitle:is(
      [data-variant='page'],
      [data-variant='small'],
      [data-variant='card'],
      [data-variant='dialog'],
      [data-variant='library']
    ) {
    color: var(--ui-normal-text);
  }

  .cthulhuUiTitle:is(
      [data-variant='page'],
      [data-variant='dialog'],
      [data-variant='row'],
      [data-variant='library']
    ) {
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .cthulhuUiTitle:is([data-variant='page'], [data-variant='row'], [data-variant='library']) {
    min-width: 0;
  }

  .cthulhuUiTitle:is([data-variant='page'], [data-variant='library']) {
    letter-spacing: -0.03em;
  }

  .cthulhuUiTitle[data-variant='page'] {
    /* Give Windows glyphs room beyond the 36px line without enlarging the layout height. */
    height: 40px;
    margin-block: -2px;
    padding-block: 2px;
  }
</style>
