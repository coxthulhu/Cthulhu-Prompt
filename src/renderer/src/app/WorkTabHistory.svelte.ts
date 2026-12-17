import { untrack } from 'svelte'
import { SvelteMap, SvelteSet } from 'svelte/reactivity'
import type { monaco } from '@renderer/common/Monaco'
import { createConsumableRequestCoordinator } from '@renderer/common/consumableRequestCoordinator.svelte.ts'
import { PROMPT_STATUS_FOLDERS, type PromptStatusFolderId } from '@shared/domain/prompt/Prompt'
import type { PromptCollection } from '@shared/domain/prompt-collection/PromptCollection'
import type { LibraryTab } from '@shared/domain/ui-state/TabSession'

/** The current destination counts toward the per-tab limit. */
const HISTORY_LIMIT = 100

/** A native selection retains which end the user was extending. */
type InputSelection = [number, number, 'forward' | 'backward' | 'none']

/** The most recently focused field of one editor visit, independent of its other visits. */
export type EditorFocus =
  | { field: 'title'; range: InputSelection }
  | { field: 'body'; selections?: monaco.ISelection[] }
  | { field: 'note'; noteId: string; selections: monaco.ISelection[] }

/** Reads the title or New Tab search selection without retaining its DOM node. */
export const inputSelection = (input: HTMLInputElement): InputSelection =>
  [input.selectionStart!, input.selectionEnd!, input.selectionDirection!]

/** A collection location that remains meaningful even when the group is empty. */
type CollectionLocation = { collectionId: string; mode: PromptStatusFolderId }

/** Prompt locations are resolved by identity when revisited, including after a move. */
type Destination =
  | { kind: 'new-tab'; range?: InputSelection }
  | (CollectionLocation & { kind: 'collection'; scrollTop: number })
  | (CollectionLocation & { kind: 'overview' })
  | (CollectionLocation & { kind: 'category'; categoryId: string })
  | { kind: 'prompt' | 'single'; promptId: string; focus?: EditorFocus }

/** Index shared by the window's tabs, built from membership even for unloaded collections. */
export const indexHistoryLocations = (collections: readonly PromptCollection[]) => {
  /** Finalized entries appear directly below their collection. */
  const prompts = new SvelteMap<string, CollectionLocation & { ownerId: string }>()
  /** Categories share an identity across Active and Backlog. */
  const categories = new SvelteSet<string>()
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
const sameDestination = (a: Destination, b: Destination): boolean => {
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

/** Browser-style history private to one live work tab, separate from its saved session. */
export class WorkTabHistory {
  /** Only membership and position drive the toolbar. Cursor updates stay local to a visit. */
  private entries = $state.raw<Destination[]>([])
  /** Current visit, including while the owning tab is in the background. */
  private index = $state(0)
  /** One pending restoration, superseded by the next navigation before hydration completes. */
  readonly restore = createConsumableRequestCoordinator<Destination>()

  /** Seed only the actual startup screen. */
  constructor(private readonly tab: LibraryTab) {
    this.entries = [this.screen()]
  }

  /** Represent a retained viewport independently of whichever tree row scrolling selected. */
  screen(): Destination {
    /** Serializable state belongs to the same tab throughout its lifetime. */
    const { collectionId, openPromptId, views } = this.tab
    if (!collectionId) return { kind: 'new-tab' }
    if (openPromptId) return { kind: 'single', promptId: openPromptId }
    /** Retained group and viewport for this visit. */
    const { selectedMode: mode, scrollTopByMode } = views[collectionId]
    return { kind: 'collection', collectionId, mode, scrollTop: scrollTopByMode[mode] ?? 0 }
  }

  /** Whether there is an earlier visit. */
  get canGoBack() { return this.index > 0 }
  /** Forward survives field and selection updates on the current visit. */
  get canGoForward() { return this.index < this.entries.length - 1 }

  /** Traversing the history never records another visit. */
  step(direction: -1 | 1): Destination | undefined {
    /** A disabled arrow or shortcut at either boundary does nothing. */
    const destination = this.entries[this.index + direction]
    if (destination) {
      this.index += direction
      this.restore.clear()
    }
    return destination
  }

  /** Record only deliberate navigation, including activations of an already selected tree row. */
  visit(destination: Destination): void {
    // Side effect: focus and creation callbacks can run inside effects that must not observe history.
    untrack(() => {
      this.restore.clear()
      /** Repeated visits retain any editing location established before a toolbar action. */
      const current = this.entries[this.index]
      if (sameDestination(current, destination)) {
        if ('promptId' in current && 'promptId' in destination) {
          if (destination.focus) current.focus = destination.focus
        } else Object.assign(current, destination)
        return
      }
      this.entries = [...this.entries.slice(0, this.index + 1), destination].slice(-HISTORY_LIMIT)
      this.index = this.entries.length - 1
    })
  }

  /** Scrolling updates a collection visit without replacing explicit prompt or category targets. */
  rememberViewport(collectionId: string, mode: PromptStatusFolderId, scrollTop: number): void {
    /** A scroll notification can arrive while a different group is mounting. */
    const current = untrack(() => this.entries[this.index])
    if (current.kind === 'collection' && current.collectionId === collectionId && current.mode === mode) {
      current.scrollTop = scrollTop
    }
  }

  /** Remove deleted visits on both sides of the cursor, retaining the screen left by a deletion. */
  prune(locations: ReturnType<typeof indexHistoryLocations>, attachedIds: ReadonlySet<string>): void {
    /** Surviving visits, with duplicates exposed by deletion folded together. */
    const retained: Destination[] = []
    /** Position of the current screen among surviving visits. */
    let position = 0
    for (const [index, entry] of this.entries.entries()) {
      if ('promptId' in entry && entry.focus?.field === 'note' && !attachedIds.has(entry.focus.noteId)) {
        if (locations.prompts.has(entry.focus.noteId)) {
          entry.promptId = entry.focus.noteId
          entry.focus = { field: 'body', selections: entry.focus.selections }
        } else entry.focus = { field: 'body' }
      }
      /** The session has already discarded views belonging to deleted collections. */
      const exists = 'promptId' in entry ? locations.prompts.has(entry.promptId)
        : entry.kind === 'new-tab' || (this.tab.views[entry.collectionId] &&
          (entry.kind !== 'category' || locations.categories.has(entry.categoryId)))
      if (!exists && index !== this.index) continue
      /** Deleted active destinations leave the user on their surviving screen. */
      const next = exists ? entry : this.screen()
      if (retained.length && sameDestination(retained.at(-1)!, next)) {
        if (index <= this.index) retained[retained.length - 1] = next
      } else retained.push(next)
      if (index === this.index) position = retained.length - 1
    }
    this.entries = retained
    this.index = position
  }
}
