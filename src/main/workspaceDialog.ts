import { ipcMain, shell } from 'electron'
import { getDialogProvider } from './dialog-provider'
import { listWorkspaces } from './Persistence/sqlite/WorkspaceDatabase'
import { data } from './Data/Data'

/** Registers managed workspace discovery and Explorer selection. */
export const setupWorkspaceDialogHandlers = (): void => {
  ipcMain.handle('select-workspace-folder', () => getDialogProvider().selectFolder())
  ipcMain.handle('list-workspaces', listWorkspaces)
  ipcMain.handle('open-workspace-folder', () => {
    /** Explorer reveals the active managed file. */
    const workspace = data.workspace.committedStore.getAllEntries()[0]?.committed
    if (workspace) shell.showItemInFolder(workspace.workspacePath)
  })
}
