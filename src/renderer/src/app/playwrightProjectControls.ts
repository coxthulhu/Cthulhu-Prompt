import { saveProjects } from '@renderer/data/Mutations/ProjectMutations'
import { libraryCollection } from '@renderer/data/Collections/LibraryCollection'
import { getSelectedLibraryId } from './librarySelection.svelte.ts'

/** Exercises project commands the UI cannot issue, such as invalid batches. */
export const playwrightProjectControls = {
  saveProjects,
  /** Reads the authoritative renderer library for stable project IDs and rollback comparisons. */
  getLibrary: () => libraryCollection.get(getSelectedLibraryId()!)
}
