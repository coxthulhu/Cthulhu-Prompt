import { ElectronAPI } from '@electron-toolkit/preload'
import type { RuntimeConfig } from '@shared/runtime/runtimeConfig'
import type { RendererErrorReport } from '@shared/ipc/RendererErrorReport'
import type { AppUpdatesApi } from '@shared/runtime/AppUpdates'

interface WindowControls {
  /** Subscribes to shared mutations committed elsewhere. */
  onCommittedSnapshots: (callback: (payload: import('@shared/ipc/AuthoritativeSnapshot').CommittedSnapshots) => void) => () => void
  minimize: () => Promise<void>
  toggleMaximize: () => Promise<void>
  close: () => Promise<void>
  confirmClose: () => Promise<void>
  isMaximized: () => Promise<boolean>
  /** Reads the OS cursor's position in the window's content, or null while the cursor is outside the window. */
  getCursorPoint: () => Promise<{ x: number; y: number } | null>
  onMaximizeChange: (callback: (isMaximized: boolean) => void) => () => void
  onCloseRequested: (callback: () => void) => () => void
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
    rendererLogging: RendererLogging
    appUpdates: AppUpdatesApi
  }
}
