import { posix as path } from 'node:path'
import type { WorkspaceContents } from '../../src/main/Persistence/sqlite/WorkspaceDatabase'
import { collectionEntryRef } from '@shared/domain/OrderContainer'
import type { ProjectInfo } from '@shared/domain/workspace/Project'
import { getContentStatusFolders, type PromptPersisted } from '@shared/domain/prompt/Prompt'
import type { PromptTemplatePersisted } from '@shared/domain/prompt-template/PromptTemplate'
import type { Category } from '@shared/domain/category/Category'
import type { Note } from '@shared/domain/note/Note'
import {
  createPromptStatusFolderLayouts, createStarterCollection,
  type CategoryOrder, type PromptCollection
} from '@shared/domain/prompt-collection/PromptCollection'
import { createDeterministicId } from './FixtureIds'

/** Build the collection record and its independently editable records for the database. */
function addCollection(
  workspace: WorkspaceContents, collectionKey: string, header: string,
  files: Record<string, string | null>, modifiedAtById: Record<string, string>
): PromptCollection {
  const prefix = path.dirname(collectionKey)
  const { collectionId, displayName, kind } = JSON.parse(header)
  const collection: PromptCollection = {
    id: collectionId, displayName, kind, folderName: path.basename(prefix),
    settings: { collectionDescription: files[prefix + '/_CollectionInfo/Description.md'] ?? null },
    statusFolders: createPromptStatusFolderLayouts()
  }
  const members = Object.entries(files).filter((entry): entry is [string, string] =>
    entry[1] !== null && entry[0].startsWith(prefix + '/'))
  const categories: Category[] = members.filter(([key]) => key.endsWith('.category.json')).map(([, value]) => JSON.parse(value))
  workspace.category.push(...categories)
  for (const status of getContentStatusFolders(kind)) {
    const groupRoot = prefix + '/' + status.directoryName + '/'
    const layout = collection.statusFolders[status.id]
    const listed = new Set<string>()
    if (layout.ordering === 'category') {
      const order = files[groupRoot + '_CategoryOrder.json']
      const groups: CategoryOrder['categories'] = order ? JSON.parse(order).categories :
        collection.statusFolders.active.categoryOrder.categories.map(({ categoryId }) => ({ categoryId, entries: [] }))
      const assigned = new Set(groups.map(({ categoryId }) => categoryId))
      layout.categoryOrder.categories = [
        groups.find((group) => group.categoryId === null) ?? { categoryId: null, entries: [] },
        ...categories.filter(({ id }) => !assigned.has(id)).map(({ id }) => ({ categoryId: id, entries: [] })),
        ...groups.filter((group) => group.categoryId !== null)
      ]
      for (const group of groups) {
        for (const ref of group.entries) listed.add(ref.id)
      }
    }
    for (const [key, value] of members) {
      if (!key.startsWith(groupRoot) || key.endsWith('/_CategoryOrder.json')) continue
      const record: PromptPersisted | PromptTemplatePersisted | Note = JSON.parse(value)
      record.modifiedAt = modifiedAtById[record.id] ?? record.modifiedAt
      if ('promptText' in record) workspace.prompt.push(record)
      else if ('templateText' in record) workspace.promptTemplate.push(record)
      else workspace.note.push(record)
      if ('kind' in record && record.kind === 'attached') continue
      const kind = 'promptText' in record ? 'prompt' : 'templateText' in record ? 'template' : 'note'
      if (layout.ordering === 'finalizedAt') {
        (kind === 'note' ? layout.noteIds : layout.promptIds).push(record.id)
      } else if (!listed.has(record.id)) {
        layout.categoryOrder.categories[0].entries.push({ id: record.id, kind })
      }
    }
  }
  workspace.promptCollection.push(collection)
  return collection
}

/** Assemble current SQLite records from the scenario's in-memory overrides. */
export function buildWorkspaceFixture(
  files: Record<string, string | null>, root: string, modifiedAtById: Record<string, string>
): WorkspaceContents {
  const metadata = files[root + '/workspace.json']
  if (!metadata) throw new Error('Missing workspace fixture: ' + root)
  const { id, name } = JSON.parse(metadata)
  const workspace: WorkspaceContents = { id, name, projects: [], promptCollection: [], category: [], prompt: [], promptTemplate: [], note: [] }
  const entries = Object.entries(files).filter((entry): entry is [string, string] =>
    entry[1] !== null && entry[0].startsWith(root + '/'))

  for (const [projectKey, metadata] of entries.filter(([key]) => key.endsWith('/ProjectInfo.json') && path.dirname(path.dirname(key)) === root)) {
    const projectRoot = path.dirname(projectKey)
    const collections: PromptCollection[] = []
    for (const [collectionKey, header] of entries.filter(([key]) => key.startsWith(projectRoot + '/') && key.endsWith('/_CollectionInfo.json'))) {
      collections.push(addCollection(workspace, collectionKey, header, files, modifiedAtById))
    }
    const project: ProjectInfo = JSON.parse(metadata)
    collections.sort((left, right) => left.folderName.localeCompare(right.folderName))
    const routine = createStarterCollection(createDeterministicId(projectRoot + ':routine'), 'routine')
    workspace.promptCollection.push(routine)
    collections.push(routine)
    workspace.projects.push({ ...project, folderName: path.basename(projectRoot), collectionEntries: collections.map(({ id }) => collectionEntryRef(id)) })
  }
  return workspace
}
