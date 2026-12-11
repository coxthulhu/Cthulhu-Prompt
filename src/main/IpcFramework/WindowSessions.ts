import type { WebContents } from 'electron'
import { COMMITTED_SNAPSHOTS_CHANNEL, type AuthoritativeSnapshot, type CommittedSnapshots } from '@shared/ipc/AuthoritativeSnapshot'

/** Only application renderers registered at window creation receive domain content. */
const windows = new Map<WebContents, string>()

/** Binds the stable session owner to the native sender across renderer reloads. */
export const registerWindowSession = (sender: WebContents, windowId: string): void => {
  windows.set(sender, windowId)
  sender.once('destroyed', () => windows.delete(sender))
}

/** Resolve private session ownership from Electron, independent of request payloads. */
export const windowIdFor = (sender: WebContents): string => {
  /** Only a registered application window can own session state. */
  const id = windows.get(sender)
  if (!id) throw new Error('Unknown window')
  return id
}

/** Publishes shared targets once, excluding the renderer that already receives the response. */
export const publishCommittedSnapshots = (
  snapshots: AuthoritativeSnapshot[], libraryId: string | null, origin?: WebContents
): void => {
  if (windows.size === 0 || (windows.size === 1 && origin && windows.has(origin))) return
  /** Membership, active tab views and layout belong exclusively to their requesting window. */
  const shared = snapshots.filter(({ entityType }) =>
    entityType !== 'windowUiState' && entityType !== 'libraryUiState' && entityType !== 'libraryTab')
  if (!shared.length) return
  /** All changed entities in this commit travel together. */
  const payload: CommittedSnapshots = { libraryId, snapshots: shared }
  for (const sender of windows.keys()) {
    if (sender === origin) continue
    try {
      sender.send(COMMITTED_SNAPSHOTS_CHANNEL, payload)
    } catch (error) {
      // A delivery failure cannot roll back SQLite or turn a successful rename into a failed move.
      console.error('Failed to deliver committed snapshots', error)
    }
  }
}
