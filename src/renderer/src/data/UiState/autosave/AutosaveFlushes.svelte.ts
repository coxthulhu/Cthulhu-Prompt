import { flushPromptClientStateAutosaves } from '@renderer/data/UiState/client-state/PromptClientStateMutations.svelte.ts'
import { flushNoteAutosaves } from '@renderer/data/Mutations/NoteMutations'
import { flushPromptInstructionSetClientStateAutosaves } from '@renderer/data/UiState/client-state/PromptInstructionSetClientStateMutations.svelte.ts'
import { flushSystemSettingsAutosaves } from '@renderer/data/UiState/autosave/SystemSettingsAutosave.svelte.ts'
import { flushUserPersistenceAutosaves } from './UserPersistenceAutosave.svelte.ts'
import { flushLibraryUiStateAutosaves } from './LibraryUiStateAutosave.svelte.ts'

type AutosaveFlushTask = () => Promise<void>

const libraryScopedAutosaveFlushTasks: AutosaveFlushTask[] = [
  flushNoteAutosaves,
  flushPromptClientStateAutosaves,
  flushPromptInstructionSetClientStateAutosaves,
  flushSystemSettingsAutosaves,
  flushLibraryUiStateAutosaves
]

const flushAutosaveTasks = async (tasks: AutosaveFlushTask[]): Promise<void> => {
  await Promise.allSettled(tasks.map((task) => task()))
}

export const flushLibraryScopedAutosaves = async (): Promise<void> => {
  await flushAutosaveTasks(libraryScopedAutosaveFlushTasks)
}

export const flushAllAutosaves = async (): Promise<void> => {
  await flushAutosaveTasks([...libraryScopedAutosaveFlushTasks, flushUserPersistenceAutosaves])
}
