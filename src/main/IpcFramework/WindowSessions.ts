import type { BrowserWindow, WebContents } from 'electron'
import { MAIN_WINDOW_ID } from '@shared/domain/user-persistence/WindowPersistence'
import { COMMITTED_SNAPSHOTS_CHANNEL, type AuthoritativeSnapshot, type CommittedSnapshots } from '@shared/ipc/AuthoritativeSnapshot'

/** Native ownership and the only part of a live tab list shared with other renderers. */
type WindowSession = {
  /** Stable session owner across renderer reloads. */
  id: string
  /** Application window associated with the registered sender. */
  window: BrowserWindow
  /** Collections currently open in this window, including single-prompt tabs. */
  collectionIds: string[]
}

/** Only application renderers registered at window creation receive domain content. */
const windows = new Map<WebContents, WindowSession>()

/** Excludes unrelated native windows when coordinating the library layout. */
export const windowSessions = (): WindowSession[] => [...windows.values()]

/** Window focus order can change independently of which window owns the application. */
export const getMainWindow = (): BrowserWindow | undefined =>
  windowSessions().find(({ id }) => id === MAIN_WINDOW_ID)?.window

/** Send only other windows' collection IDs so local navigation is always immediate. */
const publishOpenCollections = (): void => {
  for (const [sender, session] of windows) {
    sender.send('other-open-collections', windowSessions().flatMap((other) =>
      other === session ? [] : other.collectionIds))
  }
}

/** Binds the stable session owner to the native sender across renderer reloads. */
export const registerWindowSession = (window: BrowserWindow, id: string): void => {
  /** The sender stays registered until Electron destroys its native window. */
  const sender = window.webContents
  /** Each renderer reports its initial collection IDs again after a reload. */
  const session: WindowSession = { window, id, collectionIds: [] }
  windows.set(sender, session)
  sender.ipc.on('open-collections', (_, ids: unknown) => {
    if (!Array.isArray(ids) || !ids.every((value) => typeof value === 'string')) return
    session.collectionIds = ids
    if (windows.size > 1) publishOpenCollections()
  })
  // Release native ownership before Electron emits window-all-closed and initiates app.quit().
  window.once('closed', () => {
    windows.delete(sender)
    if (session.collectionIds.length) publishOpenCollections()
  })
}

/** Resolve private session ownership from Electron, independent of request payloads. */
export const windowIdFor = (sender: WebContents): string => {
  /** Only a registered application window can own session state. */
  const id = windows.get(sender)?.id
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
