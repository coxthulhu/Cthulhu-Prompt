import { contextBridge, ipcRenderer } from 'electron'
import type { TabPreview } from '@shared/ipc/TabDrag'

// The sandboxed preview receives only the tab drawing data, never the IPC event.
contextBridge.exposeInMainWorld('onTabPreview', (callback: (preview: TabPreview) => void) => {
  ipcRenderer.on('tab-preview', (_, preview: TabPreview) => callback(preview))
  // Main can now send the initial tab even if the cursor has stopped moving.
  ipcRenderer.send('tab-preview-ready')
})
