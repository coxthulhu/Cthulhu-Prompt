import { untrack } from 'svelte'
import { createConsumableRequestCoordinator } from '@renderer/common/consumableRequestCoordinator.svelte.ts'
import type { PromptStatusFolderId } from '@shared/domain/prompt/Prompt'
import { HISTORY_LIMIT, sameDestination, type Destination, type InputSelection } from '@shared/domain/ui-state/TabHistory'
import type { LibraryTab } from '@shared/domain/ui-state/TabSession'

/** Reads the title or New Tab search selection without retaining its DOM node. */
export const inputSelection = (input: HTMLInputElement): InputSelection =>
  [input.selectionStart!, input.selectionEnd!, input.selectionDirection!]

/** Browser-style navigation over the owning tab's saved visits. */
export class WorkTabHistory {
  /** One pending restoration, superseded by the next navigation before hydration completes. */
  readonly restore = createConsumableRequestCoordinator<Destination>()
  /** Defer viewport writes until capture or navigation to avoid autosaving every scroll frame. */
  private viewport?: { visit: Extract<Destination, { kind: 'collection' }>; scrollTop: number }

  /** The tab record tracks history edits through the existing session autosave. */
  constructor(private readonly tab: LibraryTab) {}

  /** Whether there is an earlier visit. */
  get canGoBack() { return this.tab.history.index > 0 }
  /** Forward survives field and selection updates on the current visit. */
  get canGoForward() { return this.tab.history.index < this.tab.history.entries.length - 1 }

  /** Restore the selected tab's field on startup without replaying a navigation. */
  restoreFocus(): void {
    /** The saved screen already supplies the viewport and tree selection. */
    const { entries, index } = this.tab.history
    /** Only a search or editor visit can have keyboard focus. */
    const current = entries[index]
    if (current.kind === 'new-tab' ? current.range : 'promptId' in current && current.focus) {
      this.restore.request(current)
    }
  }

  /** Traversing the history never records another visit. */
  step(direction: -1 | 1): Destination | undefined {
    /** The active entry changes only when the requested neighbor exists. */
    const history = this.tab.history
    /** A disabled arrow or shortcut at either boundary does nothing. */
    const destination = history.entries[history.index + direction]
    if (destination) {
      this.captureViewport()
      history.index += direction
      this.restore.clear()
    }
    return destination
  }

  /** Record only deliberate navigation, including activations of an already selected tree row. */
  visit(destination: Destination): void {
    // Side effect: focus and creation callbacks can run inside effects that must not observe history.
    untrack(() => {
      this.captureViewport()
      this.restore.clear()
      /** A new branch replaces only the visits ahead of this position. */
      const { entries, index } = this.tab.history
      /** Repeated visits retain any editing location established before a toolbar action. */
      const current = entries[index]
      if (sameDestination(current, destination)) {
        if ('promptId' in destination && !destination.focus) return
        entries[index] = destination
        return
      }
      entries.splice(index + 1, entries.length, destination)
      if (entries.length > HISTORY_LIMIT) entries.shift()
      this.tab.history.index = entries.length - 1
    })
  }

  /** Scrolling updates a collection visit without replacing explicit prompt or category targets. */
  rememberViewport(collectionId: string, mode: PromptStatusFolderId, scrollTop: number): void {
    // Side effect: scroll callbacks must not subscribe the virtual window to navigation changes.
    untrack(() => {
      /** A scroll notification can arrive while a different group is mounting. */
      const visit = this.tab.history.entries[this.tab.history.index]
      if (visit.kind === 'collection' && visit.collectionId === collectionId && visit.mode === mode) {
        this.viewport = { visit, scrollTop }
      }
    })
  }

  /** Save the last measured offset on the visit that produced it. */
  captureViewport(): void {
    if (!this.viewport) return
    this.viewport.visit.scrollTop = this.viewport.scrollTop
    this.viewport = undefined
  }
}
