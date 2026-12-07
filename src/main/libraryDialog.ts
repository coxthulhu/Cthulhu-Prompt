import { ipcMain, shell } from 'electron'
import { getDialogProvider } from './dialog-provider'
import { listLibraryPickerEntries, listLibraries } from './Persistence/sqlite/LibraryDatabase'
import { LibraryStateDataAccess } from './Persistence/sqlite/LibraryStateDataAccess'
import { data } from './Data/Data'

/** Registers managed library discovery and Explorer selection. */
export const setupLibraryDialogHandlers = (): void => {
  ipcMain.handle('select-library-folder', () => getDialogProvider().selectFolder())
  ipcMain.handle('list-libraries', listLibraries)
  ipcMain.handle('list-library-picker-entries', listLibraryPickerEntries)
  // Only a successfully restored library can acquire a last-opened timestamp.
  ipcMain.handle('record-library-open', (_, id: unknown) => {
    if (typeof id === 'string' && data.library.committedStore.getEntry(id)) {
      LibraryStateDataAccess.write(id, 'library-last-opened', null, { lastOpenedAt: Date.now() })
    }
  })
  ipcMain.handle('open-library-folder', () => {
    /** Explorer reveals the active managed file. */
    const library = data.library.committedStore.getAllEntries()[0]?.committed
    if (library) shell.showItemInFolder(library.libraryPath)
  })
}
