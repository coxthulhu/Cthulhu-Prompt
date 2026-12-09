<script lang="ts">
  import CopyButton from '@renderer/common/cthulhu-ui/buttons/CopyButton.svelte'
  import IconButtonBar from '@renderer/common/cthulhu-ui/buttons/IconButtonBar.svelte'
  import IconButton from '@renderer/common/cthulhu-ui/buttons/IconButton.svelte'
  import CopyLayersIcon from '@renderer/common/icons/CopyLayersIcon.svelte'
  import { Copy, CopyMinus, Layers } from '@lucide/svelte'

  type Props = {
    draftText: string
    copyText?: string
    onInstructionSetSelect?: () => void
    /** Opens the instruction set picker that copies as soon as an instruction set is chosen; resolves whether it copied. */
    onCopyWithInstructionSet?: () => Promise<boolean>
    // The prompt's instruction set decision controls whether Copy first copies without an instruction set.
    instructionSetSelectionState?: 'not-selected' | 'no-instruction-set' | 'selected'
    copyLabel?: string
    copyTitle?: string
    onCopySuccess?: () => void | Promise<void>
    /** Confirms prompt workflow changes before copying. */
    onBeforeCopy?: () => Promise<boolean>
  }

  let {
    draftText,
    copyText,
    onInstructionSetSelect,
    onCopyWithInstructionSet,
    // Instruction set editors omit Copy with Instruction Set and keep the standard Copy with this default state.
    instructionSetSelectionState = 'not-selected',
    copyLabel = 'Copy Task',
    copyTitle = 'Copy Task',
    onCopySuccess,
    onBeforeCopy
  }: Props = $props()

  /** Undecided prompts copy without an instruction set, which records No instruction set and turns this into the standard Copy. */
  const isCopyWithoutInstructionSet = $derived(onCopyWithInstructionSet !== undefined && instructionSetSelectionState === 'not-selected')
</script>

<IconButtonBar>
  <CopyButton
    text={copyText ?? draftText}
    icon={isCopyWithoutInstructionSet ? CopyMinus : Copy}
    label={isCopyWithoutInstructionSet ? 'Copy without Instruction Set' : copyLabel}
    title={isCopyWithoutInstructionSet ? 'Copy without Instruction Set' : copyTitle}
    hoverVariant="accent"
    testId="prompt-copy-button"
    onCopied={onCopySuccess}
    {onBeforeCopy}
  />
  {#if onCopyWithInstructionSet}
    <!-- Shows the same copied state as Copy once its dialog finishes copying. -->
    <CopyButton
      copy={onCopyWithInstructionSet}
      icon={CopyLayersIcon}
      label="Copy with Instruction Set"
      title="Copy with Instruction Set"
      testId="prompt-copy-with-instruction-set-button"
    />
  {/if}
  {#if onInstructionSetSelect}
    <IconButton
      icon={Layers}
      label="Set Instructions"
      title="Set Instructions"
      testId="prompt-instruction-set-button"
      onclick={onInstructionSetSelect}
    />
  {/if}
</IconButtonBar>
