import { ipcMain, shell } from 'electron'
import { getDialogProvider } from './dialog-provider'
import { listWorkspacePickerEntries, listWorkspaces } from './Persistence/sqlite/WorkspaceDatabase'
import { WorkspaceStateDataAccess } from './Persistence/sqlite/WorkspaceStateDataAccess'
import { data } from './Data/Data'

/** Registers managed workspace discovery and Explorer selection. */
export const setupWorkspaceDialogHandlers = (): void => {
  ipcMain.handle('select-workspace-folder', () => getDialogProvider().selectFolder())
  ipcMain.handle('list-workspaces', listWorkspaces)
  ipcMain.handle('list-workspace-picker-entries', listWorkspacePickerEntries)
  // Only a successfully restored workspace can acquire a last-opened timestamp.
  ipcMain.handle('record-workspace-open', (_, id: unknown) => {
    if (typeof id === 'string' && data.workspace.committedStore.getEntry(id)) {
      WorkspaceStateDataAccess.write(id, 'workspace-last-opened', null, { lastOpenedAt: Date.now() })
    }
  })
  ipcMain.handle('open-workspace-folder', () => {
    /** Explorer reveals the active managed file. */
    const workspace = data.workspace.committedStore.getAllEntries()[0]?.committed
    if (workspace) shell.showItemInFolder(workspace.workspacePath)
  })
}
