import type { LibraryTab } from '@shared/domain/ui-state/TabSession'
import type { LibraryUiState } from '@shared/domain/ui-state/UiState'
import type { WorkTab } from '@shared/domain/user-persistence/UserPersistence'
import type { RevisionEnvelope } from './Revision'

/** A floating tab's visible pill size and grab point relative to a new secondary window. */
export type TabPreview = { tab: WorkTab; width: number; height: number; windowOffset: { x: number; y: number } }

/** Title bar and insertion edges measured in the destination renderer's CSS pixels. */
export type TabStrip = { left: number; right: number; bottom: number; edges: number[] }

/** Only the receiving window needs the saved tab. Both get their own updated membership. */
export type TabTransfer = {
  session: RevisionEnvelope<LibraryUiState>
  tabId: string
  incoming?: RevisionEnvelope<LibraryTab>
}

/** Window-local drag requests and private notifications from the main process. */
export type TabDragApi = {
  /** A modal or loading window withdraws its strip. */
  setStrip: (strip: TabStrip | null) => void
  /** Each move includes the preview dimensions, including after a display change. */
  move: (preview: TabPreview) => void
  /** Only a normal release in floating mode can transfer a tab. */
  finish: (drop: boolean) => void
  /** Horizontal center of the insertion line, or null when leaving the destination. */
  onMarker: (callback: (x: number | null) => void) => () => void
  /** Apply one committed transfer without reopening any other tabs. */
  onTransfer: (callback: (transfer: TabTransfer) => void) => () => void
}
