import { ElectronAPI } from '@electron-toolkit/preload'
import type { RuntimeConfig } from '@shared/runtime/runtimeConfig'
import type { RendererErrorReport } from '@shared/ipc/RendererErrorReport'
import type { AppUpdatesApi } from '@shared/runtime/AppUpdates'
import type { ProvidersApi } from '@shared/runtime/Providers'
import type { TabDragApi, TabPreview } from '@shared/ipc/TabDrag'

interface WindowControls {
  /** Coordinates the floating stage of a work tab drag. */
  tabDrag: TabDragApi
  /** Opens a fresh window for the attached library. */
  newWindow: () => Promise<void>
  /** Keeps the Jump List action in sync with the main title bar. */
  setNewWindowEnabled: (enabled: boolean) => void
  /** Reopens the other windows belonging to the active library. */
  restoreWindows: () => Promise<void>
  /** Reports only collection IDs for New Tab indicators. */
  setOpenCollections: (ids: string[]) => void
  /** Subscribes to other windows' collection IDs. */
  onOtherOpenCollections: (callback: (ids: string[]) => void) => () => void
  /** Subscribes to shared mutations committed elsewhere. */
  onCommittedSnapshots: (callback: (payload: import('@shared/ipc/AuthoritativeSnapshot').CommittedSnapshots) => void) => () => void
  minimize: () => Promise<void>
  toggleMaximize: () => Promise<void>
  close: () => Promise<void>
  /** Release this window's pending save after autosaves have settled. */
  confirmSave: () => Promise<void>
  isMaximized: () => Promise<boolean>
  /** Reads the OS cursor's position in the window's content, or null while the cursor is outside the window. */
  getCursorPoint: () => Promise<{ x: number; y: number } | null>
  onMaximizeChange: (callback: (isMaximized: boolean) => void) => () => void
  /** Capture the current view before closing or moving a tab. */
  onSaveRequested: (callback: () => void) => () => void
}

/** Renderer-facing API for forwarding complete error details to persistent logging. */
interface RendererLogging {
  reportError: (report: RendererErrorReport) => void
}

declare global {
  interface Window {
    electron: ElectronAPI
    runtimeConfig: RuntimeConfig
    ipcClientId: string
    windowControls: WindowControls
    /** The preview window receives only the selected tab's appearance. */
    onTabPreview: (callback: (preview: TabPreview) => void) => void
    rendererLogging: RendererLogging
    appUpdates: AppUpdatesApi
    /** Managed CLI installation and account actions. */
    providers: ProvidersApi
  }
}
