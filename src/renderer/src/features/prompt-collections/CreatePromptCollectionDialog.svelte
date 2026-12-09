<script lang="ts">
  import { collectionIcons } from '@renderer/features/prompt-collections/collectionIcons'
  import OptionCardSelector, {
    type OptionCardSelectorItem
  } from '@renderer/common/cthulhu-ui/selectors/OptionCardSelector.svelte'
  import Subtitle from '@renderer/common/cthulhu-ui/layout/Subtitle.svelte'
  import Title from '@renderer/common/cthulhu-ui/layout/Title.svelte'
  import TitleSubtitleStack from '@renderer/common/cthulhu-ui/layout/TitleSubtitleStack.svelte'
  import { getLibrarySelectionContext } from '@renderer/app/LibrarySelectionContext'
  import { createPromptCollection } from '@renderer/data/Mutations/PromptCollectionMutations'
  import { runIpcBestEffort } from '@renderer/data/IpcFramework/IpcInvoke'
  import type { PromptCollection, PromptCollectionKind } from '@shared/domain/prompt-collection/PromptCollection'
  import PromptCollectionNameDialog from './PromptCollectionNameDialog.svelte'

  let {
    isLibraryReady,
    projectId,
    promptCollections = [],
    isPromptCollectionListLoading,
    onCreated
  } = $props<{
    /** Selected project owns the new collection. */
    projectId: string | null
    isLibraryReady: boolean
    /** Collections in the project receiving the new collection. */
    promptCollections: PromptCollection[]
    isPromptCollectionListLoading: boolean
    /** Opens the created collection once its creation succeeds. */
    onCreated?: (promptCollectionId: string) => void
  }>()

  /** Collection types offered by the side-by-side picker, with the icons their New Tab tiles use and the bullet points
      listed under each card's header. */
  const collectionTypeOptions: OptionCardSelectorItem<PromptCollectionKind>[] = [
    {
      id: 'prompt',
      label: 'Task Prompts',
      bullets: [
        'Describes one piece of work',
        'Refine it with the AI, then run it',
        "Mark it complete when it's done",
        'Apply an instruction set to guide the work'
      ],
      icon: collectionIcons.prompt,
      testId: 'create-prompt-collection-type-prompt'
    },
    {
      id: 'routine',
      label: 'Routine Prompts',
      bullets: [
        'Save work you do repeatedly',
        'Copy a routine whenever you need it',
        'Apply an instruction set to guide the work',
        'Archive it when you stop using it'
      ],
      icon: collectionIcons.routine,
      testId: 'create-prompt-collection-type-routine'
    },
    {
      id: 'instructionSet',
      label: 'Instruction Sets',
      bullets: [
        'Wraps a task when applied to it',
        'Guides how the AI does the work',
        'Lists steps for the AI to follow',
        'Sets response rules, like "be concise"'
      ],
      icon: collectionIcons.instructionSet,
      testId: 'create-prompt-collection-type-instruction-set'
    }
  ]

  const librarySelection = getLibrarySelectionContext()
  let promptCollectionNameDialog = $state<{ openDialog: () => void } | null>(null)
  /** Collection kind chosen in the dialog's type picker. */
  let kind = $state<PromptCollectionKind>('prompt')
  /** Opens the collection dialog with the Task type selected. */
  export const openDialog = () => {
    kind = 'prompt'
    promptCollectionNameDialog?.openDialog()
  }

  /** Creates one collection of the chosen kind. */
  const handleCreateCollection = async (normalizedDisplayName: string): Promise<boolean> => {
    const selectedLibraryId = librarySelection.selectedLibraryId
    if (!selectedLibraryId || !projectId) return false

    return await runIpcBestEffort(
      async () => {
        const createdPromptCollectionId = await createPromptCollection(
          selectedLibraryId,
          projectId,
          normalizedDisplayName,
          null,
          kind
        )

        onCreated?.(createdPromptCollectionId)

        return true
      },
      () => false
    )
  }
</script>

<PromptCollectionNameDialog
  bind:this={promptCollectionNameDialog}
  {isLibraryReady}
  {promptCollections}
  {isPromptCollectionListLoading}
  title="Create Collection"
  subtitle="Choose a name and type for the new collection."
  submitText="Create Collection"
  submittingText="Creating..."
  submitTestId="create-prompt-collection-button"
  inputTestId="create-prompt-collection-name-input"
  errorTestId="create-prompt-collection-name-error"
  failureMessage="Failed to create collection. Please try again."
  class="max-w-[960px]"
  onsubmit={handleCreateCollection}
>
  {#snippet trailingFields()}
    <div data-testid="create-prompt-collection-type-field">
      <TitleSubtitleStack class="mb-[7px]">
        <Title title="Collection Type" variant="small" />
        <Subtitle
          id="create-prompt-collection-type-help"
          text="Choose what the collection holds. The type can't be changed later."
        />
      </TitleSubtitleStack>
      <OptionCardSelector
        label="Collection Type"
        items={collectionTypeOptions}
        selectedId={kind}
        ariaDescribedby="create-prompt-collection-type-help"
        testId="create-prompt-collection-type-selector"
        onselect={(nextKind) => (kind = nextKind)}
      />
    </div>
  {/snippet}
</PromptCollectionNameDialog>

