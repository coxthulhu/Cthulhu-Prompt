<script lang="ts">
  import CopyButton from '@renderer/common/cthulhu-ui/buttons/CopyButton.svelte'
  import IconButtonBar from '@renderer/common/cthulhu-ui/buttons/IconButtonBar.svelte'
  import IconButton from '@renderer/common/cthulhu-ui/buttons/IconButton.svelte'
  import CopyLayersIcon from '@renderer/common/icons/CopyLayersIcon.svelte'
  import { Copy, CopyMinus, Layers } from '@lucide/svelte'

  type Props = {
    draftText: string
    copyText?: string
    onWorkflowSelect?: () => void
    /** Opens the workflow picker that copies as soon as a workflow is chosen; resolves whether it copied. */
    onCopyWithWorkflow?: () => Promise<boolean>
    // The prompt's workflow decision controls whether Copy first copies without a workflow.
    workflowSelectionState?: 'not-selected' | 'no-workflow' | 'selected'
    copyLabel?: string
    copyTitle?: string
    onCopySuccess?: () => void | Promise<void>
    /** Confirms prompt status changes before copying. */
    onBeforeCopy?: () => Promise<boolean>
  }

  let {
    draftText,
    copyText,
    onWorkflowSelect,
    onCopyWithWorkflow,
    // Workflow editors omit Copy with Workflow and keep the standard Copy with this default state.
    workflowSelectionState = 'not-selected',
    copyLabel = 'Copy Task',
    copyTitle = 'Copy Task',
    onCopySuccess,
    onBeforeCopy
  }: Props = $props()

  /** Undecided prompts copy without a workflow, which records No workflow and turns this into the standard Copy. */
  const isCopyWithoutWorkflow = $derived(onCopyWithWorkflow !== undefined && workflowSelectionState === 'not-selected')
</script>

<IconButtonBar>
  <CopyButton
    text={copyText ?? draftText}
    icon={isCopyWithoutWorkflow ? CopyMinus : Copy}
    label={isCopyWithoutWorkflow ? 'Copy without Workflow' : copyLabel}
    title={isCopyWithoutWorkflow ? 'Copy without Workflow' : copyTitle}
    hoverVariant="accent"
    testId="prompt-copy-button"
    onCopied={onCopySuccess}
    {onBeforeCopy}
  />
  {#if onCopyWithWorkflow}
    <!-- Shows the same copied state as Copy once its dialog finishes copying. -->
    <CopyButton
      copy={onCopyWithWorkflow}
      icon={CopyLayersIcon}
      label="Copy with Workflow"
      title="Copy with Workflow"
      testId="prompt-copy-with-workflow-button"
    />
  {/if}
  {#if onWorkflowSelect}
    <IconButton
      icon={Layers}
      label="Set Workflow"
      title="Set Workflow"
      testId="prompt-workflow-button"
      onclick={onWorkflowSelect}
    />
  {/if}
</IconButtonBar>
