import { COMMITTED_SNAPSHOTS_CHANNEL, type CommittedSnapshots } from '@shared/ipc/AuthoritativeSnapshot'
import { contextBridge } from 'electron'
import { electronAPI } from '@electron-toolkit/preload'
import { compactGuid } from '@shared/utilities/compactGuid'
import type { AppUpdatesApi, AppUpdateState } from '@shared/runtime/AppUpdates'
import type { ProvidersApi, ProviderStates } from '@shared/runtime/Providers'
import type { TabDragApi, TabTransfer } from '@shared/ipc/TabDrag'
import {
  DEFAULT_RUNTIME_CONFIG,
  RUNTIME_ARG_PREFIX,
  normalizeAppVersion,
  normalizeRuntimeEnvironment,
  type RuntimeConfig
} from '@shared/runtime/runtimeConfig'
import {
  RENDERER_ERROR_CHANNEL,
  type RendererErrorReport
} from '@shared/ipc/RendererErrorReport'

/** Narrow bridge used to forward renderer stacks without exposing Error objects over IPC. */
const rendererLogging = {
  reportError: (report: RendererErrorReport): void => {
    electronAPI.ipcRenderer.send(RENDERER_ERROR_CHANNEL, report)
  }
}

/** Typed updater bridge keeps release fetching and installation in the main process. */
const appUpdates: AppUpdatesApi = {
  getState: () => electronAPI.ipcRenderer.invoke('app-updates-state'),
  check: () => electronAPI.ipcRenderer.invoke('app-updates-check'),
  download: () => electronAPI.ipcRenderer.invoke('app-updates-download'),
  install: () => electronAPI.ipcRenderer.invoke('app-updates-install'),
  dismiss: () => electronAPI.ipcRenderer.invoke('app-updates-dismiss'),
  onChange: (callback) => {
    /** Electron's event object stays inside preload. */
    const listener = (_event: unknown, state: AppUpdateState): void => callback(state)
    return electronAPI.ipcRenderer.on('app-updates-changed', listener)
  }
}

/** Only the active sign-in can receive a method choice or pasted response. */
const providers: ProvidersApi = {
  getState: () => electronAPI.ipcRenderer.invoke('providers-state'),
  run: (id, action, response) => electronAPI.ipcRenderer.invoke('providers-run', id, action, response),
  onChange: (callback) => {
    /** Keep Electron event objects inside preload. */
    const listener = (_event: unknown, states: ProviderStates): void => callback(states)
    return electronAPI.ipcRenderer.on('providers-changed', listener)
  }
}

function loadRuntimeConfig(): RuntimeConfig {
  const runtimeFlag = process.argv.find((arg) => arg.startsWith(RUNTIME_ARG_PREFIX))

  if (!runtimeFlag) {
    return DEFAULT_RUNTIME_CONFIG
  }

  try {
    const encodedPayload = runtimeFlag.slice(RUNTIME_ARG_PREFIX.length)
    const decodedPayload = Buffer.from(encodedPayload, 'base64').toString('utf8')
    const parsed = JSON.parse(decodedPayload) as Partial<RuntimeConfig> & {
      environment?: string
    }

    const executionFolderName =
      typeof parsed.executionFolderName === 'string' ? parsed.executionFolderName : null
    const environment = normalizeRuntimeEnvironment(parsed.environment)
    const appVersion = normalizeAppVersion(parsed.appVersion)
    return Object.freeze({
      windowId: parsed.windowId ?? DEFAULT_RUNTIME_CONFIG.windowId,
      executionFolderName,
      environment,
      appVersion
    })
  } catch (error) {
    console.error('Failed to parse runtime config payload:', error)
    return DEFAULT_RUNTIME_CONFIG
  }
}

const runtimeConfig = loadRuntimeConfig()
const ipcClientId = compactGuid(crypto.randomUUID())

/** Keep native window identities and Electron's event objects in main and preload. */
const tabDrag: TabDragApi = {
  setStrip: (strip) => electronAPI.ipcRenderer.send('tab-strip', strip),
  move: (preview) => electronAPI.ipcRenderer.send('tab-drag-move', preview),
  finish: (drop) => electronAPI.ipcRenderer.send('tab-drag-finish', drop),
  onMarker: (callback) =>
    electronAPI.ipcRenderer.on('tab-marker', (_, x: number | null) => callback(x)),
  onTransfer: (callback) =>
    electronAPI.ipcRenderer.on('tab-transfer', (_, transfer: TabTransfer) => callback(transfer))
}

const windowControls = {
  tabDrag,
  /** Opens a new independent window in the attached library. */
  newWindow: () => electronAPI.ipcRenderer.invoke('window-new'),
  /** Forward the title bar's readiness while the library or session changes. */
  setNewWindowEnabled: (enabled: boolean) => electronAPI.ipcRenderer.send('window-new-enabled', enabled),
  /** Restores saved windows once the main renderer has remembered the current library. */
  restoreWindows: () => electronAPI.ipcRenderer.invoke('window-restore'),
  /** Advertise only the IDs needed by the other windows' Open indicators. */
  setOpenCollections: (ids: string[]) => electronAPI.ipcRenderer.send('open-collections', ids),
  /** Receive current collection membership from the other windows. */
  onOtherOpenCollections: (callback: (ids: string[]) => void) =>
    electronAPI.ipcRenderer.on('other-open-collections', (_, ids: string[]) => callback(ids)),
  /** The event and sender stay in preload, only committed records cross the bridge. */
  onCommittedSnapshots: (callback: (payload: CommittedSnapshots) => void) =>
    electronAPI.ipcRenderer.on(COMMITTED_SNAPSHOTS_CHANNEL, (_event, payload: CommittedSnapshots) => callback(payload)),
  minimize: () => electronAPI.ipcRenderer.invoke('window-minimize'),
  toggleMaximize: () => electronAPI.ipcRenderer.invoke('window-toggle-maximize'),
  close: () => electronAPI.ipcRenderer.invoke('window-close'),
  /** Acknowledge this window's pending save. */
  confirmSave: () => electronAPI.ipcRenderer.invoke('window-confirm-save'),
  isMaximized: () => electronAPI.ipcRenderer.invoke('window-is-maximized'),
  /** Reads the OS cursor's position in the window's content, or null while the cursor is outside the window. */
  getCursorPoint: () => electronAPI.ipcRenderer.invoke('window-cursor-point'),
  onMaximizeChange: (callback: (isMaximized: boolean) => void) => {
    const listener = (_event: unknown, isMaximized: boolean) => {
      callback(isMaximized)
    }
    return electronAPI.ipcRenderer.on('window-maximize-changed', listener)
  },
  /** Capture the current view before closing or moving a tab. */
  onSaveRequested: (callback: () => void) => {
    const listener = () => {
      callback()
    }
    /** A save requested during launch can now reach the mounted renderer. */
    const unsubscribe = electronAPI.ipcRenderer.on('window-save-requested', listener)
    electronAPI.ipcRenderer.send('window-ready')
    return unsubscribe
  }
}

// Use `contextBridge` APIs to expose Electron APIs to
// renderer only if context isolation is enabled, otherwise
// just add to the DOM global.
if (process.contextIsolated) {
  try {
    contextBridge.exposeInMainWorld('electron', electronAPI)
    contextBridge.exposeInMainWorld('runtimeConfig', runtimeConfig)
    contextBridge.exposeInMainWorld('ipcClientId', ipcClientId)
    contextBridge.exposeInMainWorld('windowControls', windowControls)
    contextBridge.exposeInMainWorld('rendererLogging', rendererLogging)
    contextBridge.exposeInMainWorld('appUpdates', appUpdates)
    contextBridge.exposeInMainWorld('providers', providers)
  } catch (error) {
    console.error(error)
  }
} else {
  // @ts-expect-error (define in dts)
  window.electron = electronAPI
  // @ts-expect-error (define in dts)
  window.runtimeConfig = runtimeConfig
  // @ts-expect-error (define in dts)
  window.ipcClientId = ipcClientId
  // @ts-expect-error (define in dts)
  window.windowControls = windowControls
  // @ts-expect-error (define in dts)
  window.rendererLogging = rendererLogging
  // @ts-expect-error (define in dts)
  window.appUpdates = appUpdates
  // @ts-expect-error (define in dts)
  window.providers = providers
}
