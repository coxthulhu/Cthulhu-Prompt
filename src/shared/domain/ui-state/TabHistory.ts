import { PROMPT_STATUS_FOLDERS, type PromptStatusFolderId } from '@shared/domain/prompt/Prompt'
import type { PromptCollection } from '@shared/domain/prompt-collection/PromptCollection'
import type { LibraryTab } from './TabSession'

/** The current destination counts toward the per-tab limit. */
export const HISTORY_LIMIT = 100

/** A native selection retains which end the user was extending. */
export type InputSelection = [number, number, 'forward' | 'backward' | 'none']

/** The anchor and active end of one Monaco selection, in either direction. */
type EditorSelection = {
  selectionStartLineNumber: number
  selectionStartColumn: number
  positionLineNumber: number
  positionColumn: number
}

/** The most recently focused field of one editor visit, independent of its other visits. */
export type EditorFocus =
  | { field: 'title'; range: InputSelection }
  | { field: 'body'; selections?: EditorSelection[] }
  | { field: 'note'; noteId: string; selections: EditorSelection[] }

/** A collection location that remains meaningful even when the group is empty. */
type CollectionLocation = { collectionId: string; mode: PromptStatusFolderId }

/** Prompt locations are resolved by identity when revisited, including after a move. */
export type Destination =
  | { kind: 'new-tab'; range?: InputSelection }
  | (CollectionLocation & { kind: 'collection'; scrollTop: number })
  | (CollectionLocation & { kind: 'overview' })
  | (CollectionLocation & { kind: 'category'; categoryId: string })
  | { kind: 'prompt' | 'single'; promptId: string; focus?: EditorFocus }

/** Visits before and after the current entry belong to the same work tab. */
export type TabHistory = { entries: Destination[]; index: number }

/** Represent a retained viewport independently of whichever tree row scrolling selected. */
export const tabScreen = ({ collectionId, openPromptId, views }: Pick<LibraryTab, 'collectionId' | 'openPromptId' | 'views'>): Destination => {
  if (!collectionId) return { kind: 'new-tab' }
  if (openPromptId) return { kind: 'single', promptId: openPromptId }
  /** Retained group and viewport for this visit. */
  const { selectedMode: mode, scrollTopByMode } = views[collectionId]
  return { kind: 'collection', collectionId, mode, scrollTop: scrollTopByMode[mode] ?? 0 }
}

/** Membership shared by every tab when navigating or repairing a library session. */
export const indexHistoryLocations = (collections: readonly PromptCollection[]) => {
  /** Finalized entries appear directly below their collection. */
  const prompts = new Map<string, CollectionLocation & { ownerId: string }>()
  /** Categories share an identity across Active and Backlog. */
  const categories = new Set<string>()
  for (const collection of collections) {
    for (const { id: mode } of PROMPT_STATUS_FOLDERS) {
      /** Each ordered group shares a single location among its entries. */
      const folder = collection.statusFolders[mode]
      if (folder.ordering === 'category') {
        for (const { categoryId, entries } of folder.categoryOrder.categories) {
          if (categoryId) categories.add(categoryId)
          /** Uncategorized rows use the collection itself as their owner. */
          const location = { collectionId: collection.id, mode, ownerId: categoryId ?? collection.id }
          for (const entry of entries) prompts.set(entry.id, location)
        }
      } else {
        /** Final groups ignore the category retained for later restoration. */
        const location = { collectionId: collection.id, mode, ownerId: collection.id }
        for (const entry of folder.entries) prompts.set(entry.id, location)
      }
    }
  }
  return { prompts, categories }
}

/** Match the destination, leaving field and cursor changes on the same entry. */
export const sameDestination = (a: Destination, b: Destination): boolean => {
  if (a.kind === 'new-tab' || b.kind === 'new-tab') return a.kind === b.kind
  if ('promptId' in a || 'promptId' in b) {
    return 'promptId' in a && 'promptId' in b && a.kind === b.kind && a.promptId === b.promptId
  }
  if (a.collectionId !== b.collectionId || a.mode !== b.mode) return false
  if (a.kind === 'category' || b.kind === 'category') {
    return a.kind === 'category' && b.kind === 'category' && a.categoryId === b.categoryId
  }
  return a.kind === b.kind || (a.kind === 'collection' ? a.scrollTop : 0) === (b.kind === 'collection' ? b.scrollTop : 0)
}

/** Remove deleted visits on both sides of the cursor after repairing the tab's views. */
export const pruneTabHistory = (
  tab: LibraryTab, locations: ReturnType<typeof indexHistoryLocations>, attachedIds: ReadonlySet<string>
): void => {
  /** Original position before deleted visits are removed. */
  const { entries, index } = tab.history
  /** Surviving visits, with duplicates exposed by deletion folded together. */
  const retained: Destination[] = []
  /** Position of the current screen among surviving visits. */
  let position = 0
  for (const [i, entry] of entries.entries()) {
    if ('promptId' in entry && entry.focus?.field === 'note' && !attachedIds.has(entry.focus.noteId)) {
      if (locations.prompts.has(entry.focus.noteId)) {
        entry.promptId = entry.focus.noteId
        entry.focus = { field: 'body', selections: entry.focus.selections }
      } else entry.focus = { field: 'body' }
    }
    /** Moved prompts are still reachable, including in collections this tab has never visited. */
    const exists = 'promptId' in entry ? locations.prompts.has(entry.promptId)
      : entry.kind === 'new-tab' || (tab.views[entry.collectionId] &&
        (entry.kind !== 'category' || locations.categories.has(entry.categoryId)))
    if (!exists && i !== index) continue
    /** Deleted active destinations leave the user on their surviving screen. */
    const next = exists ? entry : tabScreen(tab)
    if (retained.length && sameDestination(retained.at(-1)!, next)) {
      if (i <= index) retained[retained.length - 1] = next
    } else retained.push(next)
    if (i === index) position = retained.length - 1
  }
  // Keep the original array on clean opens so Immer skips the database write.
  if (retained.length !== entries.length || retained[position] !== entries[index]) {
    tab.history = { entries: retained, index: position }
  }
}
