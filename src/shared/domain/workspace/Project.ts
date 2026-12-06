import type { CollectionEntryRef } from '@shared/domain/OrderContainer'
import { preparePromptCollectionName } from '@shared/domain/prompt-collection/promptCollectionName'
import type { Workspace } from './Workspace'

/** Project metadata shared through the workspace database. */
export type ProjectInfo = {
  /** Stable compact GUID independent of the directory name. */
  id: string
  /** Required workspace-unique display name. */
  name: string
  /** Optional summary shown by future project management views. */
  shortDescription?: string
  /** Optional complete project description. */
  description?: string
}

/** Project metadata and user-owned collection preferences in the workspace snapshot. */
export type Project = ProjectInfo & {
  /** Actual directory discovered on disk or derived when creating and renaming. */
  folderName: string
  /** Combined order of task and template collections. */
  collectionEntries: CollectionEntryRef[]
}

/** Default project's initial display name; it has no special identity after creation. */
export const DEFAULT_PROJECT_NAME = 'Default Project'

/** Flattens collection references for workspace-wide content and template operations. */
export const getWorkspaceCollectionEntries = (workspace: Workspace): CollectionEntryRef[] =>
  workspace.projects.flatMap((project) => project.collectionEntries)

/** Resolves a collection's owning project using its stable identity. */
export const findCollectionProject = (workspace: Workspace, collectionId: string): Project | undefined =>
  workspace.projects.find((project) => project.collectionEntries.some((entry) => entry.id === collectionId))

/** Validates the project name against directory naming rules and sibling projects. */
export const getProjectNameError = (info: ProjectInfo, siblings: readonly ProjectInfo[]): string | null => {
  /** Shared naming policy strips whitespace from the directory name and ignores casing for conflicts. */
  const prepared = preparePromptCollectionName(info.name)
  if (!prepared.validation.isValid) {
    return prepared.validation.errorMessage!.replaceAll('Collection', 'Project').replaceAll('collection', 'project')
  }
  return siblings.some((project) => project.id !== info.id &&
    preparePromptCollectionName(project.name).folderName.toLowerCase() === prepared.folderName.toLowerCase())
    ? 'A project with this name already exists' : null
}

/** Rejects invalid or conflicting names and normalizes the display name. */
export const prepareProjectInfo = (info: ProjectInfo, siblings: readonly ProjectInfo[]): ProjectInfo => {
  /** First failing rule, reported with the same message the management dialog shows. */
  const error = getProjectNameError(info, siblings)
  if (error) throw new Error(error)
  return { ...info, name: preparePromptCollectionName(info.name).displayName }
}

/** Extracts shared metadata without leaking private collection ordering into workspace files. */
export const getProjectInfo = (project: ProjectInfo): ProjectInfo => ({
  id: project.id, name: project.name,
  ...(project.shortDescription !== undefined ? { shortDescription: project.shortDescription } : {}),
  ...(project.description !== undefined ? { description: project.description } : {})
})
