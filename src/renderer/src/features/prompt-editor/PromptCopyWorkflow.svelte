<script lang="ts">
  import { Copy } from '@lucide/svelte'
  import ConfirmationDialog from '@renderer/common/cthulhu-ui/dialogs/ConfirmationDialog.svelte'
  import { setPromptTemplates } from '@renderer/data/UiState/client-state/PromptClientStateMutations.svelte.ts'
  import {
    isPromptStatus,
    PROMPT_STATUS_BEHAVIORS,
    PromptStatus,
    type PromptContentStatus,
    type PromptTemplateReference
  } from '@shared/domain/prompt/Prompt'
  import PromptTemplateSelectionDialog, { type TemplateDialogMode } from './PromptTemplateSelectionDialog.svelte'
  import { applyPromptTemplates } from './promptTemplatingEngine'
  import type { MarkdownContentDraftRecord } from './markdownContentDraftRecord'

  /** Template selection, copy confirmation, and copy-driven status changes shared by prompt editor screens. */
  let {
    workspaceId,
    contentKind,
    promptDraftById,
    promptTemplateTextById,
    getStatus,
    onSetPromptStatus
  }: {
    workspaceId: string | null
    /** Templates are copied verbatim and never select templates of their own. */
    contentKind: import('@shared/domain/prompt-collection/PromptCollection').PromptCollectionKind
    /** Editor view models for every prompt that can open these dialogs. */
    promptDraftById: Record<string, MarkdownContentDraftRecord>
    /** Full template text applied to copied prompts. */
    promptTemplateTextById: Record<string, string>
    /** Current workflow status of one prompt. */
    getStatus: (promptId: string) => PromptContentStatus
    /** Applies the status change that follows a successful copy. */
    onSetPromptStatus: (promptId: string, status: PromptContentStatus) => void
  } = $props()

  let isTemplateSelectionDialogOpen = $state(false)
  /** Prompt whose templates the open selection dialog edits. */
  let templateSelectionPromptId = $state<string | null>(null)
  let templateSelectionMode = $state<TemplateDialogMode>('set-template')
  /** Settles the open dialog's pending copy so Copy with Template can show its copied state. */
  let resolveTemplateCopy: ((copied: boolean) => void) | null = null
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

  /** Returns the full text of each selected template that is still available. */
  export const getCopyTemplateTexts = (
    selectedTemplates: PromptTemplateReference[] | null | undefined
  ): string[] => {
    if (contentKind === 'template') return []
    return (selectedTemplates ?? []).flatMap((template) => {
      const selectedTemplateText = promptTemplateTextById[template.id]
      return selectedTemplateText === undefined ? [] : [selectedTemplateText]
    })
  }

  /** Opens Set Template or Copy with Template for one prompt; resolves whether the dialog copied it. */
  export const openTemplateSelection = (promptId: string, mode: TemplateDialogMode): Promise<boolean> => {
    templateSelectionPromptId = promptId
    templateSelectionMode = mode
    isTemplateSelectionDialogOpen = true
    return new Promise((resolve) => {
      resolveTemplateCopy = resolve
    })
  }

  // Side effect: a dialog that closes without starting a copy settles its pending copy as not copied.
  $effect(() => {
    if (isTemplateSelectionDialogOpen) return
    resolveTemplateCopy?.(false)
    resolveTemplateCopy = null
  })

  /** Copy without Template records No template, which turns the button into the standard Copy. */
  export const handlePromptCopySuccess = (promptId: string): void => {
    if (promptDraftById[promptId]!.templates === undefined) {
      setPromptTemplates(promptId, null)
    }
  }

  const handleTemplateSelect = (templates: PromptTemplateReference[] | null): void => {
    if (!templateSelectionPromptId) return
    setPromptTemplates(templateSelectionPromptId, templates)
  }

  const handleTemplateSelectAndCopy = async (
    templates: PromptTemplateReference[] | null
  ): Promise<void> => {
    if (!templateSelectionPromptId) return
    /** Retains the selected prompt while confirmation is open. */
    const promptId = templateSelectionPromptId
    /** Claimed before the dialog closes, so closing does not settle this copy as not copied. */
    const resolveCopied = resolveTemplateCopy
    resolveTemplateCopy = null
    if (!(await confirmPromptCopy(promptId))) {
      resolveCopied?.(false)
      return
    }
    const promptDraft = promptDraftById[promptId]!
    await window.navigator.clipboard.writeText(
      applyPromptTemplates(promptDraft.text, getCopyTemplateTexts(templates))
    )
    setPromptTemplates(promptId, templates)
    /** Both copy actions share the same successful-copy status transition. */
    const status = getStatus(promptId)
    const nextStatus = contentKind === 'prompt' && isPromptStatus(status) ? PROMPT_STATUS_BEHAVIORS[status].copyStatus : undefined
    if (nextStatus) onSetPromptStatus(promptId, nextStatus)
    resolveCopied?.(true)
  }
</script>

<PromptTemplateSelectionDialog
  bind:open={isTemplateSelectionDialogOpen}
  itemLabel={contentKind === 'routine' ? 'routine' : 'task'}
  {workspaceId}
  mode={templateSelectionMode}
  selectedTemplates={templateSelectionPromptId
    ? promptDraftById[templateSelectionPromptId]?.templates
    : undefined}
  onselect={handleTemplateSelect}
  onselectandcopy={handleTemplateSelectAndCopy}
/>

<!-- Informational confirmation is shared by Copy and both template dialogs' copy actions. -->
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
