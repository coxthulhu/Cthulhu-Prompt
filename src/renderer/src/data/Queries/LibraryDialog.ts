import type { LibraryListEntry, LibraryPickerEntry } from '@shared/domain/library/Library'
import { ipcInvoke } from '@renderer/data/IpcFramework/IpcInvoke'

export const listLibraries = () => ipcInvoke<LibraryListEntry[]>('list-libraries')

export const listLibraryPickerEntries = () =>
  ipcInvoke<LibraryPickerEntry[]>('list-library-picker-entries')

export const openLibraryFolder = () => ipcInvoke<void>('open-library-folder')

export const selectLibraryFolder = async (): Promise<string | null> => {
  const { dialogCancelled, filePaths } =
    await ipcInvoke<{ dialogCancelled: boolean; filePaths: string[] }>('select-library-folder')
  return dialogCancelled ? null : filePaths[0] ?? null
}
