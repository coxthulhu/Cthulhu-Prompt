import { ipcMain, shell } from 'electron'
import { getDialogProvider } from './dialog-provider'
import { listLibraryPickerEntries, listLibraries } from './Persistence/sqlite/LibraryDatabase'
import { data } from './Data/Data'

/** Registers managed library discovery and Explorer selection. */
export const setupLibraryDialogHandlers = (): void => {
  ipcMain.handle('select-library-folder', () => getDialogProvider().selectFolder())
  ipcMain.handle('list-libraries', listLibraries)
  ipcMain.handle('list-library-picker-entries', listLibraryPickerEntries)
  ipcMain.handle('open-library-folder', () => {
    /** Explorer reveals the active managed file. */
    const library = data.library.committedStore.getAllEntries()[0]?.committed
    if (library) shell.showItemInFolder(library.libraryPath)
  })
}
