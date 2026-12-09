<script lang="ts">
  import { NotebookPen } from '@lucide/svelte'
  import NotebookXIcon from '@renderer/common/icons/NotebookXIcon.svelte'
  import IconButton from '@renderer/common/cthulhu-ui/buttons/IconButton.svelte'
  import ConfirmationDialog from '@renderer/common/cthulhu-ui/dialogs/ConfirmationDialog.svelte'
  import { deleteNote } from '@renderer/data/Mutations/NoteMutations'
  import { runIpcBestEffort } from '@renderer/data/IpcFramework/IpcInvoke'

  /** Shared note toolbar action for prompt and instruction set editors; the note header expands and collapses the note. */
  let { noteId, noteText = '', onadd }: {
    /** Existing attachment, absent until Add Note succeeds. */
    noteId?: string
    /** Optimistic note text that decides whether deletion needs confirmation. */
    noteText?: string
    /** Adds and reveals a new note on the owning card. */
    onadd: () => void
  } = $props()
  /** Confirmation dialog state for nonblank note deletion. */
  let confirmDelete = $state(false)
  /** Whether the note has text worth confirming before deletion. */
  const hasText = $derived(noteText.trim().length > 0)
  /** Accessible label describes the button's only action. */
  const label = $derived(noteId ? 'Delete attached note' : 'Add attached note')

  /** Removes the note and its persisted visibility through the existing atomic mutation. */
  const handleDelete = (): void => {
    confirmDelete = false
    void runIpcBestEffort(() => deleteNote(noteId!))
  }

  /** Adds a missing note, deletes a blank note immediately, and confirms deletion for nonblank notes. */
  const handleClick = (): void => {
    if (!noteId) {
      onadd()
    } else if (hasText) {
      confirmDelete = true
    } else {
      handleDelete()
    }
  }
</script>

<IconButton
  icon={noteId ? NotebookXIcon : NotebookPen}
  {label}
  title={label}
  hoverVariant={noteId ? 'danger' : 'neutral'}
  testId="attached-note-button"
  onclick={handleClick}
/>

<ConfirmationDialog
  bind:open={confirmDelete}
  title="Delete Attached Note"
  description="Are you sure you want to permanently delete this attached note?"
  confirmText="Delete"
  confirmTestId="attached-note-confirm-delete"
  oncancel={() => { confirmDelete = false }}
  onconfirm={handleDelete}
/>
