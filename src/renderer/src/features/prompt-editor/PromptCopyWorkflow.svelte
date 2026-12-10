<script lang="ts">
  import { Copy } from '@lucide/svelte'
  import ConfirmationDialog from '@renderer/common/cthulhu-ui/dialogs/ConfirmationDialog.svelte'
  import { setPromptRulesets } from '@renderer/data/UiState/client-state/PromptClientStateMutations.svelte.ts'
  import {
    isPromptStatus,
    PROMPT_STATUS_BEHAVIORS,
    PromptStatus,
    type PromptContentStatus,
    type PromptRulesetReference
  } from '@shared/domain/prompt/Prompt'
  import PromptRulesetSelectionDialog, { type RulesetDialogMode } from './PromptRulesetSelectionDialog.svelte'
  import { applyPromptRulesets } from './promptRulesetEngine'
  import type { MarkdownContentDraftRecord } from './markdownContentDraftRecord'

  /** Ruleset selection, copy confirmation, and copy-driven status changes shared by prompt editor screens. */
  let {
    libraryId,
    contentKind,
    promptDraftById,
    promptRulesetTextById,
    getStatus,
    onSetPromptStatus
  }: {
    libraryId: string | null
    /** Rulesets are copied verbatim and never select rulesets of their own. */
    contentKind: import('@shared/domain/prompt-collection/PromptCollection').PromptCollectionKind
    /** Editor view models for every prompt that can open these dialogs. */
    promptDraftById: Record<string, MarkdownContentDraftRecord>
    /** Full ruleset text applied to copied prompts. */
    promptRulesetTextById: Record<string, string>
    /** Current workflow status of one prompt. */
    getStatus: (promptId: string) => PromptContentStatus
    /** Applies the status change that follows a successful copy. */
    onSetPromptStatus: (promptId: string, status: PromptContentStatus) => void
  } = $props()

  let isRulesetSelectionDialogOpen = $state(false)
  /** Prompt whose rulesets the open selection dialog edits. */
  let rulesetSelectionPromptId = $state<string | null>(null)
  let rulesetSelectionMode = $state<RulesetDialogMode>('set-ruleset')
  /** Settles the open dialog's pending copy so Copy with Ruleset can show its copied state. */
  let resolveRulesetCopy: ((copied: boolean) => void) | null = null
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

  /** Returns the full text of each selected ruleset that is still available. */
  export const getCopyRulesetTexts = (
    selectedRulesets: PromptRulesetReference[] | null | undefined
  ): string[] => {
    if (contentKind === 'ruleset') return []
    return (selectedRulesets ?? []).flatMap((ruleset) => {
      const selectedRulesetText = promptRulesetTextById[ruleset.id]
      return selectedRulesetText === undefined ? [] : [selectedRulesetText]
    })
  }

  /** Opens Set Ruleset or Copy with Ruleset for one prompt; resolves whether the dialog copied it. */
  export const openRulesetSelection = (promptId: string, mode: RulesetDialogMode): Promise<boolean> => {
    rulesetSelectionPromptId = promptId
    rulesetSelectionMode = mode
    isRulesetSelectionDialogOpen = true
    return new Promise((resolve) => {
      resolveRulesetCopy = resolve
    })
  }

  // Side effect: a dialog that closes without starting a copy settles its pending copy as not copied.
  $effect(() => {
    if (isRulesetSelectionDialogOpen) return
    resolveRulesetCopy?.(false)
    resolveRulesetCopy = null
  })

  /** Copy without Ruleset records No ruleset, which turns the button into the standard Copy. */
  export const handlePromptCopySuccess = (promptId: string): void => {
    if (promptDraftById[promptId]!.rulesets === undefined) {
      setPromptRulesets(promptId, null)
    }
  }

  const handleRulesetSelect = (rulesets: PromptRulesetReference[] | null): void => {
    if (!rulesetSelectionPromptId) return
    setPromptRulesets(rulesetSelectionPromptId, rulesets)
  }

  const handleRulesetSelectAndCopy = async (
    rulesets: PromptRulesetReference[] | null
  ): Promise<void> => {
    if (!rulesetSelectionPromptId) return
    /** Retains the selected prompt while confirmation is open. */
    const promptId = rulesetSelectionPromptId
    /** Claimed before the dialog closes, so closing does not settle this copy as not copied. */
    const resolveCopied = resolveRulesetCopy
    resolveRulesetCopy = null
    if (!(await confirmPromptCopy(promptId))) {
      resolveCopied?.(false)
      return
    }
    const promptDraft = promptDraftById[promptId]!
    await window.navigator.clipboard.writeText(
      applyPromptRulesets(promptDraft.text, getCopyRulesetTexts(rulesets))
    )
    setPromptRulesets(promptId, rulesets)
    /** Both copy actions share the same successful-copy status transition. */
    const status = getStatus(promptId)
    const nextStatus = contentKind === 'prompt' && isPromptStatus(status) ? PROMPT_STATUS_BEHAVIORS[status].copyStatus : undefined
    if (nextStatus) onSetPromptStatus(promptId, nextStatus)
    resolveCopied?.(true)
  }
</script>

<PromptRulesetSelectionDialog
  bind:open={isRulesetSelectionDialogOpen}
  itemLabel={contentKind === 'routine' ? 'routine' : 'task'}
  {libraryId}
  mode={rulesetSelectionMode}
  selectedRulesets={rulesetSelectionPromptId
    ? promptDraftById[rulesetSelectionPromptId]?.rulesets
    : undefined}
  onselect={handleRulesetSelect}
  onselectandcopy={handleRulesetSelectAndCopy}
/>

<!-- Informational confirmation is shared by Copy and both ruleset dialogs' copy actions. -->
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
