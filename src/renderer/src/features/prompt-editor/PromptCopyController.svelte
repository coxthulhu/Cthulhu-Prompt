<script lang="ts">
  import { Copy } from '@lucide/svelte'
  import ConfirmationDialog from '@renderer/common/cthulhu-ui/dialogs/ConfirmationDialog.svelte'
  import { setPromptWorkflows } from '@renderer/data/UiState/client-state/PromptClientStateMutations.svelte.ts'
  import {
    isPromptStatus,
    PROMPT_STATUS_BEHAVIORS,
    PromptStatus,
    type PromptContentStatus,
    type PromptWorkflowReference
  } from '@shared/domain/prompt/Prompt'
  import PromptWorkflowSelectionDialog, { type WorkflowDialogMode } from './PromptWorkflowSelectionDialog.svelte'
  import { applyPromptWorkflows } from './promptWorkflowEngine'
  import type { MarkdownContentDraftRecord } from './markdownContentDraftRecord'

  /** Workflow selection, copy confirmation, and copy-driven status changes shared by prompt editor screens. */
  let {
    libraryId,
    contentKind,
    promptDraftById,
    promptWorkflowTextById,
    getStatus,
    onSetPromptStatus
  }: {
    libraryId: string | null
    /** Workflows are copied verbatim and never select workflows of their own. */
    contentKind: import('@shared/domain/prompt-collection/PromptCollection').PromptCollectionKind
    /** Editor view models for every prompt that can open these dialogs. */
    promptDraftById: Record<string, MarkdownContentDraftRecord>
    /** Full workflow text applied to copied prompts. */
    promptWorkflowTextById: Record<string, string>
    /** Current status of one prompt. */
    getStatus: (promptId: string) => PromptContentStatus
    /** Applies the status change that follows a successful copy. */
    onSetPromptStatus: (promptId: string, status: PromptContentStatus) => void
  } = $props()

  let isWorkflowSelectionDialogOpen = $state(false)
  /** Prompt whose workflows the open selection dialog edits. */
  let workflowSelectionPromptId = $state<string | null>(null)
  let workflowSelectionMode = $state<WorkflowDialogMode>('set-workflow')
  /** Settles the open dialog's pending copy so Copy with Workflow can show its copied state. */
  let resolveWorkflowCopy: ((copied: boolean) => void) | null = null
  /** Suspends either copy action until the user accepts its status change. */
  let pendingCopyConfirmation = $state<{
    status: PromptContentStatus
    resolve: (confirmed: boolean) => void
  } | null>(null)

  /** Confirms copying only when it moves a prompt out of an inactive status. */
  export const confirmPromptCopy = (promptId: string): Promise<boolean> => {
    /** Current status supplies both the confirmation condition and its explanation. */
    const status = getStatus(promptId)
    if (contentKind !== 'prompt' || (status !== PromptStatus.Backlog && status !== PromptStatus.Completed && status !== PromptStatus.Archived)) {
      return Promise.resolve(true)
    }
    return new Promise((resolve) => {
      pendingCopyConfirmation = { status, resolve }
    })
  }

  /** Closes the confirmation and resumes or cancels the suspended copy action. */
  const resolveCopyConfirmation = (confirmed: boolean): void => {
    pendingCopyConfirmation!.resolve(confirmed)
    pendingCopyConfirmation = null
  }

  /** Returns the full text of each selected workflow that is still available. */
  export const getCopyWorkflowTexts = (
    selectedWorkflows: PromptWorkflowReference[] | null | undefined
  ): string[] => {
    if (contentKind === 'workflow') return []
    return (selectedWorkflows ?? []).flatMap((workflow) => {
      const selectedWorkflowText = promptWorkflowTextById[workflow.id]
      return selectedWorkflowText === undefined ? [] : [selectedWorkflowText]
    })
  }

  /** Opens Set Workflow or Copy with Workflow for one prompt; resolves whether the dialog copied it. */
  export const openWorkflowSelection = (promptId: string, mode: WorkflowDialogMode): Promise<boolean> => {
    workflowSelectionPromptId = promptId
    workflowSelectionMode = mode
    isWorkflowSelectionDialogOpen = true
    return new Promise((resolve) => {
      resolveWorkflowCopy = resolve
    })
  }

  // Side effect: a dialog that closes without starting a copy settles its pending copy as not copied.
  $effect(() => {
    if (isWorkflowSelectionDialogOpen) return
    resolveWorkflowCopy?.(false)
    resolveWorkflowCopy = null
  })

  /** Copy without Workflow records No workflow, which turns the button into the standard Copy. */
  export const handlePromptCopySuccess = (promptId: string): void => {
    if (promptDraftById[promptId]!.workflows === undefined) {
      setPromptWorkflows(promptId, null)
    }
  }

  const handleWorkflowSelect = (workflows: PromptWorkflowReference[] | null): void => {
    if (!workflowSelectionPromptId) return
    setPromptWorkflows(workflowSelectionPromptId, workflows)
  }

  const handleWorkflowSelectAndCopy = async (
    workflows: PromptWorkflowReference[] | null
  ): Promise<void> => {
    if (!workflowSelectionPromptId) return
    /** Retains the selected prompt while confirmation is open. */
    const promptId = workflowSelectionPromptId
    /** Claimed before the dialog closes, so closing does not settle this copy as not copied. */
    const resolveCopied = resolveWorkflowCopy
    resolveWorkflowCopy = null
    if (!(await confirmPromptCopy(promptId))) {
      resolveCopied?.(false)
      return
    }
    const promptDraft = promptDraftById[promptId]!
    await window.navigator.clipboard.writeText(
      applyPromptWorkflows(promptDraft.text, getCopyWorkflowTexts(workflows))
    )
    setPromptWorkflows(promptId, workflows)
    /** Both copy actions share the same successful-copy status transition. */
    const status = getStatus(promptId)
    const nextStatus = contentKind === 'prompt' && isPromptStatus(status) ? PROMPT_STATUS_BEHAVIORS[status].copyStatus : undefined
    if (nextStatus) onSetPromptStatus(promptId, nextStatus)
    resolveCopied?.(true)
  }
</script>

<PromptWorkflowSelectionDialog
  bind:open={isWorkflowSelectionDialogOpen}
  itemLabel={contentKind === 'routine' ? 'routine' : 'task'}
  {libraryId}
  mode={workflowSelectionMode}
  selectedWorkflows={workflowSelectionPromptId
    ? promptDraftById[workflowSelectionPromptId]?.workflows
    : undefined}
  onselect={handleWorkflowSelect}
  onselectandcopy={handleWorkflowSelectAndCopy}
/>

<!-- Informational confirmation is shared by Copy and both workflow dialogs' copy actions. -->
<ConfirmationDialog
  open={pendingCopyConfirmation !== null}
  variant="informational"
  icon={Copy}
  title="Copy Task"
  description={`Copying this task will move it from ${pendingCopyConfirmation?.status} to In Progress.`}
  confirmText="Copy and Move"
  confirmTestId="prompt-confirm-copy-button"
  closeOnOutsideClick={false}
  oncancel={() => resolveCopyConfirmation(false)}
  onconfirm={() => resolveCopyConfirmation(true)}
/>
