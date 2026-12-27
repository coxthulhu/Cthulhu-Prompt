<script lang="ts">
  import { tick } from 'svelte'
  import { Folder, Settings } from '@lucide/svelte'
  import { STARTER_COLLECTION_KINDS } from '@shared/domain/prompt-collection/PromptCollection'
  import { getProjectNameError, type ProjectInfo } from '@shared/domain/library/Project'
  import type { Library } from '@shared/domain/library/Library'
  import { compactGuid } from '@shared/utilities/compactGuid'
  import ConfirmationDialog from '@renderer/common/cthulhu-ui/dialogs/ConfirmationDialog.svelte'
  import ManagementDialog from '@renderer/common/cthulhu-ui/dialogs/ManagementDialog.svelte'
  import { runIpcBestEffort } from '@renderer/data/IpcFramework/IpcInvoke'
  import { flushAllAutosaves } from '@renderer/data/UiState/autosave/AutosaveFlushes.svelte.ts'
  import { saveProjects } from '@renderer/data/Mutations/ProjectMutations'
  import ManagementMarkdownField from '../management/ManagementMarkdownField.svelte'
  import ManagementEditor from '../management/ManagementEditor.svelte'
  import LabeledTextField from '@renderer/common/cthulhu-ui/forms/LabeledTextField.svelte'

  /** Editable local copy of one existing or newly staged project. */
  type ProjectDraft = {
    id: string
    name: string
    shortDescription: string
    description: string
    /** Name validation appears after the user edits it. */
    nameInteracted: boolean
  }

  /** Library whose projects are managed; null while no library is open. */
  let { library }: { library: Library | null } = $props()

  /** Component-scoped identity prevents separate dialogs from sharing Monaco models. */
  const modelOwnerId = globalThis.crypto.randomUUID()
  /** Increasing identity gives every dialog opening fresh Monaco draft models. */
  let editorSessionId = $state(0)
  /** Controls whether the project management modal is visible. */
  let isDialogOpen = $state(false)
  /** Normalized project list captured when the dialog opened for change detection. */
  let originalProjectsJson = $state('')
  /** Retained editable project drafts in the order they will be saved. */
  let drafts = $state<ProjectDraft[]>([])
  /** Currently selected project draft. */
  let selectedId = $state<string | null>(null)
  /** Existing project awaiting delete confirmation before its removal is staged. */
  let pendingDeleteId = $state<string | null>(null)
  /** Name input of the selected draft, focused when a new draft is added. */
  let nameInput = $state<HTMLInputElement | null>(null)
  /** Prevents duplicate saves while project persistence is pending. */
  let isSubmitting = $state(false)
  /** General persistence failure displayed until the user edits or closes. */
  let submissionError = $state<string | null>(null)

  /** Converts a draft into the normalized metadata that the planner persists. */
  const toProjectInfo = (draft: ProjectDraft): ProjectInfo => ({
    id: draft.id,
    name: draft.name.trim(),
    ...(draft.shortDescription.trim() ? { shortDescription: draft.shortDescription.trim() } : {}),
    ...(draft.description.trim() ? { description: draft.description } : {})
  })

  /** Normalized retained projects in submission order. */
  const projectInfos = $derived(drafts.map(toProjectInfo))
  /** Validate every project name against the complete retained list. */
  const nameErrors = $derived(projectInfos.map((info) => getProjectNameError(info, projectInfos)))
  /** Currently selected retained draft. */
  const selectedDraft = $derived(drafts.find((draft) => draft.id === selectedId) ?? null)
  /** Name validation message for the selected draft. */
  const selectedNameError = $derived(nameErrors[drafts.findIndex((draft) => draft.id === selectedId)])
  /** Existing project shown in the delete confirmation. */
  const pendingDeleteDraft = $derived(drafts.find((draft) => draft.id === pendingDeleteId) ?? null)
  /** Selector items showing each project's collection count, or the starter count for new drafts. */
  const selectorItems = $derived(
    drafts.map((draft) => {
      /** Saved collection count, or the starter collections a new project will receive. */
      const count = library?.projects.find((project) => project.id === draft.id)?.collectionEntries.length ??
        STARTER_COLLECTION_KINDS.length
      return {
        id: draft.id,
        icon: Folder,
        text: draft.name.trim() || 'New Project',
        detail: `${count} ${count === 1 ? 'collection' : 'collections'}`
      }
    })
  )
  /** Whether retained drafts differ from the opening snapshot, ignoring blank new drafts. */
  const hasChanges = $derived(
    JSON.stringify(
      projectInfos.filter((info) => info.name || info.shortDescription || info.description)
    ) !== originalProjectsJson
  )
  /** Creates an untouched draft from saved or blank project metadata. */
  const createDraft = (project: ProjectInfo): ProjectDraft => ({
    id: project.id,
    name: project.name,
    shortDescription: project.shortDescription ?? '',
    description: project.description ?? '',
    nameInteracted: false
  })

  /** Collection membership may change independently of the editable project metadata. */
  const stale = $derived(isDialogOpen &&
    JSON.stringify(library?.projects.map(createDraft).map(toProjectInfo)) !== originalProjectsJson)
  /** Submission availability after library, change, and draft validation. */
  const canSubmit = $derived(
    library !== null && !stale && !isSubmitting && hasChanges && !nameErrors.some(Boolean)
  )

  /** Focuses the selected draft's name once its editor has rendered. */
  const focusName = async (): Promise<void> => {
    await tick()
    nameInput?.focus()
  }

  /** Appends an empty draft at the end, selects it, and focuses its name. */
  const addDraft = (): string => {
    /** Stable client-generated project ID used by optimistic and main projections. */
    const id = compactGuid(globalThis.crypto.randomUUID())
    drafts.push(createDraft({ id, name: '' }))
    selectedId = id
    submissionError = null
    void focusName()
    return id
  }

  /** Opens the dialog to one project, or to a new draft that is opened after saving when openCreatedProject is set. */
  export const openDialog = (options: { projectId?: string; createProject?: boolean }): void => {
    if (!library) return
    drafts = library.projects.map(createDraft)
    originalProjectsJson = JSON.stringify(drafts.map(toProjectInfo))
    editorSessionId += 1
    submissionError = null
    selectedId = options.projectId ?? drafts[0]?.id ?? null
    isDialogOpen = true
    /** Draft appended and selected for a New Project button. */
    if (options.createProject) addDraft()
  }

  /** Clears every unsaved project draft when the dialog closes. */
  const resetDialog = (): void => {
    isDialogOpen = false
    drafts = []
    selectedId = null
    pendingDeleteId = null
    submissionError = null
  }

  /** Selects one retained draft without discarding edits to the previous draft. */
  const selectDraft = (projectId: string): void => {
    selectedId = projectId
    submissionError = null
  }

  /** Stages a new project order without changing the selected draft. */
  const reorderDrafts = (projectIds: string[]): void => {
    drafts = projectIds.map((id) => drafts.find((draft) => draft.id === id)!)
    submissionError = null
  }

  /** Stages a draft's removal and selects the next project, then the previous one. */
  const removeDraft = (projectId: string): void => {
    /** Removed draft index used to choose the nearest retained selection. */
    const index = drafts.findIndex((draft) => draft.id === projectId)
    drafts.splice(index, 1)
    selectedId = drafts[index]?.id ?? drafts[index - 1]?.id ?? null
    submissionError = null
  }

  /** Removes new drafts immediately and asks before staging deletion of a saved project. */
  const deleteSelectedDraft = (): void => {
    if (!selectedDraft) return
    if (library?.projects.some((project) => project.id === selectedDraft.id)) pendingDeleteId = selectedDraft.id
    else removeDraft(selectedDraft.id)
  }

  /** Persists the complete retained list through one atomic project mutation. */
  const handleSubmit = async (): Promise<void> => {
    if (!canSubmit) return
    isSubmitting = true
    submissionError = null
    /** Library and submitted values captured before the asynchronous save. */
    const libraryId = library!.id
    const projects = projectInfos
    /** New project opened after saving, if the + button's draft was retained. */
    const didSave = await runIpcBestEffort(
      async () => {
        await flushAllAutosaves()
        if (stale) return false
        await saveProjects(libraryId, projects)
        return true
      },
      () => false
    )
    if (didSave) resetDialog()
    else submissionError = 'Failed to save project changes. Please try again.'
    isSubmitting = false
  }

  /** Closes project management and discards all unsaved drafts. */
  const handleCancel = (): void => {
    if (!isSubmitting) resetDialog()
  }
</script>

<!-- Library project management with retained multi-item drafts saved as one batch. -->
<ManagementDialog
  bind:open={isDialogOpen}
  icon={Settings}
  title="Manage Projects"
  subtitle={library?.libraryName ?? ''}
  listLabel="All Projects"
  items={selectorItems}
  {selectedId}
  addText="New Project"
  itemTestIdPrefix="manage-project-selector"
  addTestId="manage-projects-new-button"
  submitTestId="manage-projects-save-button"
  cancelTestId="manage-projects-close-button"
  dragHandleTestIdPrefix="manage-projects-drag-handle"
  {isSubmitting}
  {canSubmit}
  {hasChanges}
  {stale}
  {submissionError}
  onselect={selectDraft}
  onadd={addDraft}
  onreorder={reorderDrafts}
  oncancel={handleCancel}
  onsubmit={handleSubmit}
>
  {#if selectedDraft}
    {#key selectedDraft.id}
      <ManagementEditor
        icon={Folder}
        label={selectedDraft.name.trim() || 'New Project'}
        detail="Project settings"
        deleteLabel="Delete project"
        deleteTestId="manage-projects-delete-button"
        disabled={isSubmitting}
        ondelete={deleteSelectedDraft}
      >
        <LabeledTextField
          id="manage-project-name-input"
          title="Project Name"
          help="Required. Names must be unique in this library."
          required
          bind:value={selectedDraft.name}
          bind:ref={nameInput}
          errorMessage={selectedDraft.nameInteracted && !isSubmitting ? selectedNameError : null}
          errorTestId="manage-project-name-error"
          disabled={isSubmitting}
          oninput={() => {
            selectedDraft.nameInteracted = true
          }}
        />
        <LabeledTextField
          id="manage-project-short-description-input"
          title="Short Description"
          help="A brief summary to help you recognize this project."
          bind:value={selectedDraft.shortDescription}
          disabled={isSubmitting}
        />
        <ManagementMarkdownField
          id="manage-project-full-description-input"
          title="Full Description"
          help="Describe what this project covers and how its collections are used."
          modelKey={`${modelOwnerId}-${editorSessionId}-${selectedDraft.id}`}
          bind:value={selectedDraft.description}
        />
      </ManagementEditor>
    {/key}
  {/if}
</ManagementDialog>

<ConfirmationDialog
  open={pendingDeleteDraft !== null}
  title="Delete Project"
  subtitle={pendingDeleteDraft?.name.trim()}
  description="This project and everything in its collections will be permanently deleted when you save your changes."
  typedConfirmationAction="delete this project"
  confirmText="Delete project"
  confirmTestId="manage-projects-confirm-delete-button"
  oncancel={() => {
    pendingDeleteId = null
  }}
  onconfirm={() => {
    removeDraft(pendingDeleteId!)
    pendingDeleteId = null
  }}
/>
