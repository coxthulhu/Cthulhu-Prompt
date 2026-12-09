import { compactGuid } from '@shared/utilities/compactGuid'
import { getProjectInfo, type ProjectInfo } from '@shared/domain/library/Project'
import { planSaveProjects, type SaveProjectsCommand } from '@shared/domain/library/ProjectDomainMutations'
import { libraryCollection } from '@renderer/data/Collections/LibraryCollection'
import { runImmediateRendererDomainMutation } from '@renderer/data/IpcFramework/RendererDomainMutation'
import { flushAllAutosaves } from '@renderer/data/UiState/autosave/AutosaveFlushes.svelte.ts'

/** Saves the complete ordered draft list, then opens navigateToProjectId when supplied; callers allocate stable draft IDs. */
export const saveProjects = async (libraryId: string, projects: ProjectInfo[]): Promise<void> => {
  await flushAllAutosaves()
  /** Current ownership determines which drafts require empty starter collections. */
  const library = libraryCollection.get(libraryId)
  if (!library) throw new Error('Library not loaded')
  /** Stable starter identities and public metadata are the only draft data sent to main. */
  const command: SaveProjectsCommand = { libraryId, projects: projects.map((project) => ({
    project: getProjectInfo(project),
    starterCollections: library.projects.some((existing) => existing.id === project.id) ? null : {
      promptCollectionId: compactGuid(crypto.randomUUID()), instructionSetCollectionId: compactGuid(crypto.randomUUID()),
      routineCollectionId: compactGuid(crypto.randomUUID())
    }
  })) }
  await runImmediateRendererDomainMutation({ mutation: { command, plan: planSaveProjects }, ipc: { channel: 'save-projects' }, renderer: {
    mutate: ({ collections }) => {
      for (const { starterCollections } of command.projects) {
        if (!starterCollections) continue
        for (const id of [starterCollections.promptCollectionId, starterCollections.instructionSetCollectionId]) {
          collections.promptCollectionClientState.insert({ id, hasLoadedInitialData: false })
        }
      }
    }
  } })
}

/** Moves one project right after another, or first when previousProjectId is null, keeping the others' order. */
export const moveProject = async (libraryId: string, projectId: string, previousProjectId: string | null): Promise<void> => {
  /** Saved projects in their current order. */
  const projects = libraryCollection.get(libraryId)!.projects
  /** Every other project, with the moved one inserted after its new predecessor below. */
  const nextProjects = projects.filter((project) => project.id !== projectId)
  nextProjects.splice(
    nextProjects.findIndex((project) => project.id === previousProjectId) + 1,
    0,
    projects.find((project) => project.id === projectId)!
  )
  await saveProjects(libraryId, nextProjects)
}
