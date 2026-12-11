import { Archive, Check, CircleCheckBig, Clock, ListTodo } from '@lucide/svelte'
import { getPromptStatusFolderDefinition, PROMPT_STATUS_FOLDERS, PromptStatusFolderId, type PromptContentStatus } from '@shared/domain/prompt/Prompt'

import { getStatusFolderEntries, type PromptCollection } from '@shared/domain/prompt-collection/PromptCollection'

/** Renderer icons kept outside the shared status-folder definitions. */
const groupIcons = {
  [PromptStatusFolderId.Active]: { icon: ListTodo, toggleIcon: ListTodo },
  [PromptStatusFolderId.Completed]: { icon: CircleCheckBig, toggleIcon: Check },
  [PromptStatusFolderId.Archived]: { icon: Archive, toggleIcon: Archive },
  [PromptStatusFolderId.Backlog]: { icon: Clock, toggleIcon: Clock }
}

/** Header filters show category-ordered folders before finalized groups, with their renderer icons. */
export const promptStatusGroups = [
  ...PROMPT_STATUS_FOLDERS.filter((group) => group.ordering === 'category'),
  ...PROMPT_STATUS_FOLDERS.filter((group) => group.ordering === 'finalizedAt')
].map((group) => ({
  ...group,
  ...groupIcons[group.id]
}))

/** Sidebar retains finalized sections above the category-ordered folders. */
export const sidebarPromptStatusGroups = [
  ...promptStatusGroups.filter((group) => group.ordering === 'finalizedAt'),
  ...promptStatusGroups.filter((group) => group.ordering === 'category')
]
/** Counts loaded prompts, workflows, and standalone notes in each exact group owned by the selected collection. */
export const getPromptStatusGroupCounts = (
  collection: PromptCollection | null,
  entries: readonly { id: string; status: PromptContentStatus }[]
): Record<PromptStatusFolderId, number> => {
  /** Loaded membership keyed once for all group counts. */
  const groupByEntryId = new Map(
    entries.map((entry) => [entry.id, getPromptStatusFolderDefinition(entry.status).id])
  )
  return Object.fromEntries(PROMPT_STATUS_FOLDERS.map((group) => [
    group.id,
    collection
      ? getStatusFolderEntries(collection.statusFolders[group.id]).filter(
          (entry) => groupByEntryId.get(entry.id) === group.id
        ).length
      : 0
  ])) as Record<PromptStatusFolderId, number>
}
