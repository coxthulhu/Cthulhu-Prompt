<script lang="ts">
  import { Copy } from '@lucide/svelte'
  import ConfirmationDialog from '@renderer/common/cthulhu-ui/dialogs/ConfirmationDialog.svelte'
  import { setPromptInstructionSets } from '@renderer/data/UiState/client-state/PromptClientStateMutations.svelte.ts'
  import {
    isPromptStatus,
    PROMPT_STATUS_BEHAVIORS,
    PromptStatus,
    type PromptContentStatus,
    type PromptInstructionSetReference
  } from '@shared/domain/prompt/Prompt'
  import PromptInstructionSetSelectionDialog, { type InstructionSetDialogMode } from './PromptInstructionSetSelectionDialog.svelte'
  import { applyPromptInstructionSets } from './promptInstructionSetEngine'
  import type { MarkdownContentDraftRecord } from './markdownContentDraftRecord'

  /** Instruction set selection, copy confirmation, and copy-driven status changes shared by prompt editor screens. */
  let {
    libraryId,
    contentKind,
    promptDraftById,
    promptInstructionSetTextById,
    getStatus,
    onSetPromptStatus
  }: {
    libraryId: string | null
    /** Instruction sets are copied verbatim and never select instruction sets of their own. */
    contentKind: import('@shared/domain/prompt-collection/PromptCollection').PromptCollectionKind
    /** Editor view models for every prompt that can open these dialogs. */
    promptDraftById: Record<string, MarkdownContentDraftRecord>
    /** Full instruction set text applied to copied prompts. */
    promptInstructionSetTextById: Record<string, string>
    /** Current workflow status of one prompt. */
    getStatus: (promptId: string) => PromptContentStatus
    /** Applies the status change that follows a successful copy. */
    onSetPromptStatus: (promptId: string, status: PromptContentStatus) => void
  } = $props()

  let isInstructionSetSelectionDialogOpen = $state(false)
  /** Prompt whose instruction sets the open selection dialog edits. */
  let instructionSetSelectionPromptId = $state<string | null>(null)
  let instructionSetSelectionMode = $state<InstructionSetDialogMode>('set-instruction-set')
  /** Settles the open dialog's pending copy so Copy with Instruction Set can show its copied state. */
  let resolveInstructionSetCopy: ((copied: boolean) => void) | null = null
  /** Suspends either copy action until the user accepts its status change. */
  let pendingCopyConfirmation = $state<{
    status: PromptContentStatus
    resolve: (confirmed: boolean) => void
  } | null>(null)

  /** Confirms copying only when it moves a prompt out of an inactive workflow. */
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

  /** Returns the full text of each selected instruction set that is still available. */
  export const getCopyInstructionSetTexts = (
    selectedInstructionSets: PromptInstructionSetReference[] | null | undefined
  ): string[] => {
    if (contentKind === 'instructionSet') return []
    return (selectedInstructionSets ?? []).flatMap((instructionSet) => {
      const selectedInstructionSetText = promptInstructionSetTextById[instructionSet.id]
      return selectedInstructionSetText === undefined ? [] : [selectedInstructionSetText]
    })
  }

  /** Opens Set Instructions or Copy with Instruction Set for one prompt; resolves whether the dialog copied it. */
  export const openInstructionSetSelection = (promptId: string, mode: InstructionSetDialogMode): Promise<boolean> => {
    instructionSetSelectionPromptId = promptId
    instructionSetSelectionMode = mode
    isInstructionSetSelectionDialogOpen = true
    return new Promise((resolve) => {
      resolveInstructionSetCopy = resolve
    })
  }

  // Side effect: a dialog that closes without starting a copy settles its pending copy as not copied.
  $effect(() => {
    if (isInstructionSetSelectionDialogOpen) return
    resolveInstructionSetCopy?.(false)
    resolveInstructionSetCopy = null
  })

  /** Copy without Instruction Set records No instruction set, which turns the button into the standard Copy. */
  export const handlePromptCopySuccess = (promptId: string): void => {
    if (promptDraftById[promptId]!.instructionSets === undefined) {
      setPromptInstructionSets(promptId, null)
    }
  }

  const handleInstructionSetSelect = (instructionSets: PromptInstructionSetReference[] | null): void => {
    if (!instructionSetSelectionPromptId) return
    setPromptInstructionSets(instructionSetSelectionPromptId, instructionSets)
  }

  const handleInstructionSetSelectAndCopy = async (
    instructionSets: PromptInstructionSetReference[] | null
  ): Promise<void> => {
    if (!instructionSetSelectionPromptId) return
    /** Retains the selected prompt while confirmation is open. */
    const promptId = instructionSetSelectionPromptId
    /** Claimed before the dialog closes, so closing does not settle this copy as not copied. */
    const resolveCopied = resolveInstructionSetCopy
    resolveInstructionSetCopy = null
    if (!(await confirmPromptCopy(promptId))) {
      resolveCopied?.(false)
      return
    }
    const promptDraft = promptDraftById[promptId]!
    await window.navigator.clipboard.writeText(
      applyPromptInstructionSets(promptDraft.text, getCopyInstructionSetTexts(instructionSets))
    )
    setPromptInstructionSets(promptId, instructionSets)
    /** Both copy actions share the same successful-copy status transition. */
    const status = getStatus(promptId)
    const nextStatus = contentKind === 'prompt' && isPromptStatus(status) ? PROMPT_STATUS_BEHAVIORS[status].copyStatus : undefined
    if (nextStatus) onSetPromptStatus(promptId, nextStatus)
    resolveCopied?.(true)
  }
</script>

<PromptInstructionSetSelectionDialog
  bind:open={isInstructionSetSelectionDialogOpen}
  itemLabel={contentKind === 'routine' ? 'routine' : 'task'}
  {libraryId}
  mode={instructionSetSelectionMode}
  selectedInstructionSets={instructionSetSelectionPromptId
    ? promptDraftById[instructionSetSelectionPromptId]?.instructionSets
    : undefined}
  onselect={handleInstructionSetSelect}
  onselectandcopy={handleInstructionSetSelectAndCopy}
/>

<!-- Informational confirmation is shared by Copy and both instruction set dialogs' copy actions. -->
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
