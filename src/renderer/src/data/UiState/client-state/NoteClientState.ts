import { noteClientStateCollection } from '@renderer/data/Collections/NoteClientStateCollection'
import { noteEditorMeasuredHeight } from '@renderer/data/UiState/cache/NoteEditorUiCache.svelte.ts'
import { MIN_PROMPT_FONT_SIZE, MAX_PROMPT_FONT_SIZE } from '@shared/domain/settings/SystemSettings'

/** Discard stale heights for every cached font after a note changes elsewhere. */
export const clearNoteMeasurements = (id: string): void => {
  for (let fontSize = MIN_PROMPT_FONT_SIZE; fontSize <= MAX_PROMPT_FONT_SIZE; fontSize += 1) {
    noteEditorMeasuredHeight.clear(`${id}:${fontSize}`)
  }
}

/** Removes session markers and font-specific measurements for deleted notes. */
export const deleteNoteClientStates = (noteIds: string[]): void => {
  for (const id of noteIds) {
    if (noteClientStateCollection.has(id)) noteClientStateCollection.delete(id)
    clearNoteMeasurements(id)
  }
}
