<script lang="ts">
  import type { Snippet } from 'svelte'
  import CopyButton from '@renderer/common/cthulhu-ui/buttons/CopyButton.svelte'
  import IconButtonBar from '@renderer/common/cthulhu-ui/buttons/IconButtonBar.svelte'
  import IconButton from '@renderer/common/cthulhu-ui/buttons/IconButton.svelte'
  import { Layers, Zap } from '@lucide/svelte'

  type Props = {
    /** Attached-note and open-editor actions supplied by the owning editor. */
    trailingActions?: Snippet
    draftText: string
    /** Standalone notes omit the Copy button. */
    canCopy?: boolean
    copyText?: string
    onTemplateSelect?: () => void
    onTemplateSelectAndCopy?: () => void
    // The prompt's template decision controls whether Copy or quick selection is available.
    templateSelectionState?: 'not-selected' | 'no-template' | 'selected'
    copyLabel?: string
    copyTitle?: string
    onCopySuccess?: () => void | Promise<void>
    /** Confirms prompt workflow changes before copying. */
    onBeforeCopy?: () => Promise<boolean>
  }

  let {
    trailingActions,
    draftText,
    canCopy = true,
    copyText,
    onTemplateSelect,
    onTemplateSelectAndCopy,
    // Template editors omit quick selection and retain Copy with this default state.
    templateSelectionState = 'not-selected',
    copyLabel = 'Copy Task',
    copyTitle = 'Copy Task',
    onCopySuccess,
    onBeforeCopy
  }: Props = $props()
</script>

<IconButtonBar>
  {#if canCopy && (!onTemplateSelectAndCopy || templateSelectionState !== 'not-selected')}
    <CopyButton
      text={copyText ?? draftText}
      label={copyLabel}
      title={copyTitle}
      hoverVariant="accent"
      testId="prompt-copy-button"
      onCopied={onCopySuccess}
      {onBeforeCopy}
    />
  {/if}
  {#if onTemplateSelectAndCopy && templateSelectionState === 'not-selected'}
    <IconButton
      icon={Zap}
      label="Select Template and Copy"
      title="Select Template and Copy"
      testId="prompt-template-and-copy-button"
      onclick={onTemplateSelectAndCopy}
    />
  {/if}
  {#if onTemplateSelect}
    <IconButton
      icon={Layers}
      label="Set Template"
      title="Set Template"
      testId="prompt-template-button"
      onclick={onTemplateSelect}
    />
  {/if}
  {@render trailingActions?.()}
</IconButtonBar>
