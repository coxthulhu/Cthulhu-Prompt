import type { PromptCollection } from '@shared/domain/prompt-collection/PromptCollection'
import type { PromptSummaryData } from '@shared/domain/prompt/Prompt'
import type { PromptWorkflowPersisted } from '@shared/domain/prompt-workflow/PromptWorkflow'
import type { LibraryUiState } from '@shared/domain/ui-state/UiState'
import type { RevisionEnvelope } from '@shared/ipc/Revision'
import type { IpcResult } from '@shared/ipc/IpcResult'
import type { AuthoritativeSnapshotPayload } from '@shared/ipc/AuthoritativeSnapshot'
import type { Project } from './Project'
import { preparePromptCollectionName } from '../prompt-collection/promptCollectionName'

export interface LibraryCollections {
  id: string
  /** Projects in this user's persisted order. */
  projects: Project[]
}

export interface Library extends LibraryCollections {
  libraryPath: string
  libraryName: string
  /** Last successful open on this machine, in epoch milliseconds. */
  lastOpenedAt: number | null
}

/** Managed library identity used for discovery and name validation. */
export type LibraryListEntry = { id: string; name: string; path: string }

/** A snapshot of one managed library for Home's Open Library dialog. */
export interface LibraryPickerEntry extends LibraryListEntry {
  promptCount: number
  collectionCount: number
  projectCount: number
  fileSizeBytes: number
  /** Last successful open on this machine, in epoch milliseconds. */
  lastOpenedAt: number | null
  isCurrent: boolean
}

/** Uses the same filename, validation and uniqueness rules in the dialog and on disk. */
export const prepareLibraryName = (input: string, catalog: LibraryListEntry[]) => {
  /** Existing library names follow the prompt collection naming rules. */
  const { displayName, folderName, validation } = preparePromptCollectionName(input)
  /** Spaces and casing do not distinguish two managed library filenames. */
  const duplicate = catalog.some((entry) =>
    preparePromptCollectionName(entry.name).folderName.toLowerCase() === folderName.toLowerCase()
  )
  /** Preserve the validation message for invalid names before reporting a collision. */
  const error = validation.isValid
    ? duplicate ? 'A library with this name already exists' : null
    : validation.errorMessage!.replace('Collection name', 'Library name')
  return { displayName, folderName, error }
}

/** Command data for creating and seeding a new library. */
export type CreateLibraryPayload = {
  libraryName: string
  includeExamplePrompts: boolean
}

/** Identifies the open library and the new name for its managed database. */
export type RenameLibraryPayload = { libraryId: string; libraryName: string }

/** Managed filename and committed revisions returned after a successful rename. */
export type RenamedLibrary = AuthoritativeSnapshotPayload & { path: string }

export type CloseLibraryPayload = Record<string, never>

export type LoadLibraryByPathRequest = {
  libraryPath: string
}

export type LoadLibraryByPathResult = IpcResult<{
  library: RevisionEnvelope<Library>
  libraryUiState: RevisionEnvelope<LibraryUiState>
  promptCollections: Array<RevisionEnvelope<PromptCollection>>
  categories: Array<RevisionEnvelope<import('@shared/domain/category/Category').Category>>
  prompts: Array<RevisionEnvelope<PromptSummaryData>>
  /** Full notes available independently of owner editor hydration. */
  notes: Array<RevisionEnvelope<import('@shared/domain/note/Note').Note>>
  /** User visibility preferences loaded alongside attached notes. */
  attachedNoteUiStates: Array<RevisionEnvelope<import('@shared/domain/ui-state/AttachedNoteUiState').AttachedNoteUiState>>
  promptWorkflows: Array<RevisionEnvelope<PromptWorkflowPersisted>>
}>
