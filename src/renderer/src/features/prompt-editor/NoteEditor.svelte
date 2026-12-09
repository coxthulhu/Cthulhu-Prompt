<script lang="ts">
  import type { ComponentProps } from 'svelte'
  import type { StandaloneNote } from '@shared/domain/note/Note'
  import { createNoteEditorModelUri } from '@renderer/common/Monaco'
  import { notesCollection } from '@renderer/data/Collections/NotesCollection'
  import { mutatePacedNoteUpdate } from '@renderer/data/Mutations/NoteMutations'
  import { AUTOSAVE_MS } from '@renderer/data/UiState/autosave/draftAutosave'
  import { recordPromptEditorMeasuredHeight } from '@renderer/data/UiState/cache/PromptEditorUiCache.svelte.ts'
  import { PROMPT_INSTRUCTION_SET_EDITOR_COMPACT_LAYOUT_MAX_WIDTH_PX } from './promptEditorSizing'
  import MarkdownContentEditor from './MarkdownContentEditor.svelte'

  type Props = Omit<
    ComponentProps<typeof MarkdownContentEditor>,
    | 'metadataInstructionSetLabel'
    | 'metadataInstructionSetState'
    | 'modelUri'
    | 'compactLayoutMaxWidthPx'
    | 'onTitleChange'
    | 'onTextChange'
    | 'isNote'
  >

  /** Standalone note card or full-screen editor; promptId is the note's ID. */
  let { promptId, ...props }: Props = $props()

  /** Saves the title and body together, since each paced note command replaces the pending one. */
  const saveNote = (edit: { title?: string; noteText?: string }): void => {
    /** Canonical note supplying the field that is not being edited. */
    const note = notesCollection.get(promptId) as StandaloneNote
    mutatePacedNoteUpdate({ noteId: promptId, title: note.title, noteText: note.noteText, ...edit }, AUTOSAVE_MS)
  }
</script>

<!-- Shares the attached note's Monaco model, so separated text carries over unchanged. -->
<MarkdownContentEditor
  {...props}
  {promptId}
  isNote
  metadataInstructionSetLabel={null}
  modelUri={createNoteEditorModelUri(promptId)}
  compactLayoutMaxWidthPx={PROMPT_INSTRUCTION_SET_EDITOR_COMPACT_LAYOUT_MAX_WIDTH_PX}
  onTitleChange={(title) => saveNote({ title })}
  onTextChange={(noteText, measurement) => {
    /** Layout notifications must not mark or save unchanged note text. */
    const textChanged = (notesCollection.get(promptId) as StandaloneNote).noteText !== noteText
    recordPromptEditorMeasuredHeight(promptId, measurement, textChanged)
    if (textChanged) saveNote({ noteText })
  }}
/>
