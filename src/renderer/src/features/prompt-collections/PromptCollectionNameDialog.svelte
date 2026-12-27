<script lang="ts">
  import type { Snippet } from 'svelte'
  import Dialog from '@renderer/common/cthulhu-ui/dialogs/Dialog.svelte'
  import LabeledTextField from '@renderer/common/cthulhu-ui/forms/LabeledTextField.svelte'
  import { mergeClasses } from '@renderer/common/cthulhu-ui/mergeClasses'
  import { FolderPlus, type LucideIcon } from '@lucide/svelte'
  import type { PromptCollection } from '@shared/domain/prompt-collection/PromptCollection'
  import {
    hasPromptCollectionNameConflict,
    preparePromptCollectionName,
    PROMPT_COLLECTION_NAME_CONFLICT_ERROR
  } from '@shared/domain/prompt-collection/promptCollectionName'

  type SubmitPromptCollectionName = (displayName: string, folderName: string) => Promise<boolean>

  let {
    isLibraryReady,
    promptCollections = [],
    isPromptCollectionListLoading,
    title,
    subtitle,
    submitText,
    submittingText,
    submitTestId,
    inputTestId,
    errorTestId,
    rowLabel = 'Collection Name',
    initialDisplayName = '',
    unchangedDisplayName = null,
    duplicatePromptCollectionId = null,
    failureMessage,
    icon = FolderPlus,
    trailingFields,
    class: className,
    onsubmit
  } = $props<{
    isLibraryReady: boolean
    promptCollections: PromptCollection[]
    isPromptCollectionListLoading: boolean
    title: string
    subtitle: string
    submitText: string
    submittingText: string
    submitTestId: string
    inputTestId: string
    errorTestId: string
    rowLabel?: string
    initialDisplayName?: string
    unchangedDisplayName?: string | null
    duplicatePromptCollectionId?: string | null
    failureMessage: string
    icon?: LucideIcon
    /** Extra fields shown below the collection name field. */
    trailingFields?: Snippet
    /** Dialog classes merged over the default width, such as a wider max width. */
    class?: string
    onsubmit: SubmitPromptCollectionName
  }>()

  let isDialogOpen = $state(false)
  let displayName = $state('')
  let submissionError = $state<string | null>(null)
  let hasInteractedWithInput = $state(false)
  let isSubmitting = $state(false)

  export const openDialog = (nextDisplayName = initialDisplayName) => {
    if (!isLibraryReady) return

    displayName = nextDisplayName
    submissionError = null
    hasInteractedWithInput = false
    isDialogOpen = true
  }

  const preparedName = $derived(preparePromptCollectionName(displayName))
  const validation = $derived(preparedName.validation)
  const normalizedDisplayName = $derived(preparedName.displayName)
  const preparedFolderName = $derived(preparedName.folderName)
  // Display-name edits remain meaningful when the sanitized disk name stays the same.
  const isUnchangedDisplayName = $derived(
    unchangedDisplayName !== null && normalizedDisplayName === unchangedDisplayName
  )
  const hasDuplicateFolderName = $derived.by(
    () =>
      validation.isValid &&
      !isPromptCollectionListLoading &&
      Boolean(preparedFolderName) &&
      hasPromptCollectionNameConflict(promptCollections, preparedFolderName, duplicatePromptCollectionId)
  )
  const validationMessage = $derived(
    !validation.isValid
      ? (validation.errorMessage ?? null)
      : hasDuplicateFolderName
        ? PROMPT_COLLECTION_NAME_CONFLICT_ERROR
        : null
  )
  const errorMessage = $derived(
    !isSubmitting && hasInteractedWithInput ? validationMessage : null
  )
  const isValid = $derived(
    Boolean(
      !validationMessage &&
      validation.isValid &&
      isLibraryReady &&
      !isPromptCollectionListLoading &&
      !isUnchangedDisplayName
    )
  )

  const resetDialog = () => {
    isDialogOpen = false
    displayName = ''
    submissionError = null
    hasInteractedWithInput = false
  }

  const handleSubmit = async () => {
    if (!isValid) return

    submissionError = null
    isSubmitting = true

    const wasSubmitted = await onsubmit(normalizedDisplayName, preparedName.folderName)

    if (wasSubmitted) {
      resetDialog()
    } else {
      submissionError = failureMessage
    }

    isSubmitting = false
  }

  const handleCancel = () => {
    if (isSubmitting) return

    resetDialog()
  }
</script>

<Dialog
  bind:open={isDialogOpen}
  class={mergeClasses('w-full max-w-[520px]', className)}
  icon={icon}
  {title}
  {subtitle}
  submitText={isSubmitting ? submittingText : submitText}
  submitDisabled={!isValid || isSubmitting}
  cancelDisabled={isSubmitting}
  submitError={submissionError}
  submitErrorTestId="prompt-collection-submit-error"
  {submitTestId}
  submitVariant="accent"
  oncancel={handleCancel}
  onsubmit={handleSubmit}
>
  <div class="cthulhuPromptCollectionNameDialogFields grid min-w-0 gap-[17px] px-4 py-4">
    <div data-testid="prompt-collection-name-field">
      <LabeledTextField
        id={inputTestId}
        title={rowLabel}
        help="Required. Names must be unique within this project."
        required
        bind:value={displayName}
        placeholder="Name..."
        {errorMessage}
        {errorTestId}
        disabled={isSubmitting}
        oninput={() => {
          hasInteractedWithInput = true
          submissionError = null
        }}
      />
    </div>
    {@render trailingFields?.()}
  </div>
</Dialog>

<style>
  .cthulhuPromptCollectionNameDialogFields {
    overflow: visible;
  }
</style>
