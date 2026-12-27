<script lang="ts">
  import type { Snippet } from 'svelte'
  import type { HTMLAttributes } from 'svelte/elements'
  import Subtitle from '@renderer/common/cthulhu-ui/layout/Subtitle.svelte'
  import Title from '@renderer/common/cthulhu-ui/layout/Title.svelte'
  import TitleSubtitleStack from '@renderer/common/cthulhu-ui/layout/TitleSubtitleStack.svelte'
  import { mergeClasses } from '@renderer/common/cthulhu-ui/mergeClasses'

  type Props = Omit<HTMLAttributes<HTMLDivElement>, 'title'> & {
    title: string
    help: string
    /** ID of the help text, for the control's aria-describedby. */
    helpId?: string
    required?: boolean
    /** Button at the end of the heading, such as one that adds an item to the field's list. */
    action?: Snippet
    /** Control below the heading. It may render nothing, such as for an empty list. */
    children: Snippet
  }

  let { title, help, helpId, required = false, action, children, class: className, ...restProps }: Props = $props()
</script>

<!-- Dialog field with its title and help text above any control. Use LabeledTextField for a plain text input. -->
<div class={mergeClasses('cthulhuUiLabeledField', className)} {...restProps}>
  <div class="cthulhuUiLabeledFieldHeading">
    <TitleSubtitleStack>
      <div class="flex items-center gap-1">
        <Title {title} variant="small" />
        {#if required}
          <span class="text-sm leading-5 text-[var(--ui-muted-text)]">*</span>
        {/if}
      </div>
      <Subtitle id={helpId} text={help} />
    </TitleSubtitleStack>
    {@render action?.()}
  </div>
  {@render children()}
</div>

<style>
  .cthulhuUiLabeledField {
    min-width: 0;
  }

  .cthulhuUiLabeledFieldHeading {
    align-items: center;
    display: flex;
    gap: 12px;
    margin-bottom: 7px;
  }

  /* Leave no gap when the control renders nothing. */
  .cthulhuUiLabeledFieldHeading:last-child {
    margin-bottom: 0;
  }
</style>
