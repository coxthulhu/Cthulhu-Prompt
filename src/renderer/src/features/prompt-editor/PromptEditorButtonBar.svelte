<script lang="ts">
  import CopyButton from '@renderer/common/cthulhu-ui/buttons/CopyButton.svelte'
  import IconButtonBar from '@renderer/common/cthulhu-ui/buttons/IconButtonBar.svelte'
  import IconButton from '@renderer/common/cthulhu-ui/buttons/IconButton.svelte'
  import CopyLayersIcon from '@renderer/common/icons/CopyLayersIcon.svelte'
  import { Copy, CopyMinus, Layers } from '@lucide/svelte'

  type Props = {
    draftText: string
    copyText?: string
    onTemplateSelect?: () => void
    /** Opens the template picker that copies as soon as a template is chosen; resolves whether it copied. */
    onCopyWithTemplate?: () => Promise<boolean>
    // The prompt's template decision controls whether Copy first copies without a template.
    templateSelectionState?: 'not-selected' | 'no-template' | 'selected'
    copyLabel?: string
    copyTitle?: string
    onCopySuccess?: () => void | Promise<void>
    /** Confirms prompt workflow changes before copying. */
    onBeforeCopy?: () => Promise<boolean>
  }

  let {
    draftText,
    copyText,
    onTemplateSelect,
    onCopyWithTemplate,
    // Template editors omit Copy with Template and keep the standard Copy with this default state.
    templateSelectionState = 'not-selected',
    copyLabel = 'Copy Task',
    copyTitle = 'Copy Task',
    onCopySuccess,
    onBeforeCopy
  }: Props = $props()

  /** Undecided prompts copy without a template, which records No template and turns this into the standard Copy. */
  const isCopyWithoutTemplate = $derived(onCopyWithTemplate !== undefined && templateSelectionState === 'not-selected')
</script>

<IconButtonBar>
  <CopyButton
    text={copyText ?? draftText}
    icon={isCopyWithoutTemplate ? CopyMinus : Copy}
    label={isCopyWithoutTemplate ? 'Copy without Template' : copyLabel}
    title={isCopyWithoutTemplate ? 'Copy without Template' : copyTitle}
    hoverVariant="accent"
    testId="prompt-copy-button"
    onCopied={onCopySuccess}
    {onBeforeCopy}
  />
  {#if onCopyWithTemplate}
    <!-- Shows the same copied state as Copy once its dialog finishes copying. -->
    <CopyButton
      copy={onCopyWithTemplate}
      icon={CopyLayersIcon}
      label="Copy with Template"
      title="Copy with Template"
      testId="prompt-copy-with-template-button"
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
</IconButtonBar>
