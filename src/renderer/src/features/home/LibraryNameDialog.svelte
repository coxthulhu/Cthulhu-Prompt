<script lang="ts">
  import { untrack } from 'svelte'
  import Dialog from '@renderer/common/cthulhu-ui/dialogs/Dialog.svelte'
  import FloatingValidationMessage from '@renderer/common/cthulhu-ui/forms/FloatingValidationMessage.svelte'
  import MessageRow from '@renderer/common/cthulhu-ui/layout/MessageRow.svelte'
  import Subtitle from '@renderer/common/cthulhu-ui/layout/Subtitle.svelte'
  import TextInput from '@renderer/common/cthulhu-ui/forms/TextInput.svelte'
  import Title from '@renderer/common/cthulhu-ui/layout/Title.svelte'
  import TitleSubtitleStack from '@renderer/common/cthulhu-ui/layout/TitleSubtitleStack.svelte'
  import ToggleButton from '@renderer/common/cthulhu-ui/buttons/ToggleButton.svelte'
  import { prepareLibraryName, type LibraryListEntry } from '@shared/domain/library/Library'
  import { FolderPlus, Pencil } from '@lucide/svelte'
  import type { LibrarySelectionResult } from '@renderer/features/library/types'

  /** Shared library name form, mounted fresh for each Create or Rename action. */
  let {
    mode, initialName = '', onclose,
    isLibraryLoading,
    libraries,
    onsave
  } = $props<{
    mode: 'create' | 'rename'
    initialName?: string
    onclose: () => void
    libraries: LibraryListEntry[]
    isLibraryLoading: boolean
    onsave: (
      libraryName: string,
      includeExamplePrompts: boolean
    ) => Promise<LibrarySelectionResult>
  }>()

  /** Name used for both the library label and its managed filename. */
  let libraryName = $state(untrack(() => initialName))
  /** Include the bundled examples when seeding the starter collections. */
  let includeExamples = $state(true)
  /** Delay validation feedback until the name has been edited. */
  let hasInteractedWithName = $state(false)
  /** A failed save leaves the name available for correction or retry. */
  let submissionError = $state<string | null>(null)

  /** Validate against the current profile's catalog as the name changes. */
  const libraryNameError = $derived(prepareLibraryName(libraryName, libraries).error)
  /** Show the inline error only after the user has edited the name. */
  const displayedLibraryNameError = $derived(hasInteractedWithName ? libraryNameError : null)
  /** A rename needs an actual name change and both actions require a valid name. */
  const submitDisabled = $derived(Boolean(libraryNameError || isLibraryLoading || libraryName.trim() === initialName))
  /** Each operation keeps its own action label while a save is in progress. */
  const submitText = $derived(mode === 'create'
    ? isLibraryLoading ? 'Creating...' : 'Create Library'
    : isLibraryLoading ? 'Renaming...' : 'Rename Library')

  /** Saves the library name and keeps the draft available on failure. */
  const saveLibraryName = async () => {
    if (submitDisabled) {
      return
    }

    submissionError = null

    /** The shell reports persistence errors to this dialog. */
    const result = await onsave(libraryName.trim(), includeExamples)
    if (result.success) onclose()
    else submissionError = result.message
  }

</script>

<Dialog
  open
  class="w-full max-w-[620px]"
  icon={mode === 'create' ? FolderPlus : Pencil}
  title={mode === 'create' ? 'Create Library' : 'Rename Library'}
  subtitle={mode === 'create' ? 'Choose a name for your new library.' : 'Choose a new name for this library.'}
  {submitText}
  {submitDisabled}
  submitTestId={mode + '-library-submit-button'}
  submitVariant="accent"
  oncancel={onclose}
  cancelDisabled={isLibraryLoading}
  onsubmit={saveLibraryName}
>
  <div class="grid min-w-0 gap-[17px] overflow-visible px-4 py-4">
    <div data-testid={mode + '-library-name-field'}>
      <TitleSubtitleStack class="mb-[7px]">
        <div class="flex items-center gap-1">
          <Title title="Library Name" variant="small" />
          <span class="text-sm leading-5 text-[var(--ui-muted-text)]">*</span>
        </div>
        <Subtitle id="library-name-help" text="This name is also used for the library file." />
      </TitleSubtitleStack>
      <FloatingValidationMessage
        message={displayedLibraryNameError}
        textTestId={mode + '-library-name-error'}
      >
        <TextInput
          id="library-name-input"
          class="w-full"
          bind:value={libraryName}
          aria-label="Library Name"
          aria-describedby="library-name-help"
          placeholder="Name..."
          data-testid={mode + '-library-name-input'}
          aria-invalid={displayedLibraryNameError ? 'true' : undefined}
          disabled={isLibraryLoading}
          oninput={() => {
            hasInteractedWithName = true
            submissionError = null
          }}
        />
      </FloatingValidationMessage>
    </div>

    {#if submissionError}
      <MessageRow
        text={submissionError}
        variant="danger"
        textTestId={mode + '-library-submit-error'}
        class="w-full"
      />
    {/if}

    {#if mode === 'create'}
      <div data-testid="create-library-examples-row">
        <TitleSubtitleStack class="mb-[7px]">
          <Title title="Add Examples" variant="small" />
          <Subtitle
            text="Include example prompts in the starter collections."
          />
        </TitleSubtitleStack>
        <ToggleButton
          testId="create-library-examples-toggle"
          pressed={includeExamples}
          disabled={isLibraryLoading}
          onclick={() => {
            includeExamples = !includeExamples
          }}
        />
      </div>
    {/if}
  </div>
</Dialog>
