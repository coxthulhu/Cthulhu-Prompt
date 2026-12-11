// eslint-disable-next-line no-restricted-imports -- Windows requires releasing and moving the library file around the domain commit.
import { existsSync, renameSync } from 'node:fs'
import { join } from 'node:path'
import { prepareLibraryName, type RenamedLibrary, type RenameLibraryPayload } from '@shared/domain/library/Library'
import { planRenameLibrary } from '@shared/domain/library/LibraryDomainMutations'
import { withMainDomainMutation } from '../Mutations/DomainMutation'
import { attachLibrary, detachLibrary, isAttachedLibrary, listLibraries } from '../Persistence/sqlite/LibraryDatabase'
import { librariesDirectory } from '../Persistence/sqlite/LibraryDirectory'

/** Holds the mutation queue from Windows handle release through database commit or file restoration. */
export const renameLibrary = ({ libraryId, libraryName }: RenameLibraryPayload, sender: Electron.WebContents): Promise<RenamedLibrary> =>
  withMainDomainMutation(async (commit) => {
    /** Resolve the source by identity so IPC callers cannot supply a filesystem path. */
    const catalog = listLibraries()
    /** Home can rename only the attached library. */
    const current = catalog.find((entry) => entry.id === libraryId)
    if (!current || !isAttachedLibrary(current.path)) throw new Error('Library is not open')
    /** Apply creation's naming rules, allowing a new spelling of the same name. */
    const name = prepareLibraryName(libraryName, catalog.filter((entry) => entry.id !== libraryId))
    if (name.error) throw new Error(name.error)
    /** Final managed filename associated with the new display name. */
    const path = join(librariesDirectory(), name.folderName + '.cthulhuprompt')
    if (!isAttachedLibrary(path) && existsSync(path)) throw new Error('A library with this name already exists')

    detachLibrary()
    /** Restore the old filename only if the Windows move succeeded. */
    let moved = false
    try {
      if (current.path !== path) {
        renameSync(current.path, path)
        moved = true
      }
      attachLibrary(path)
      /** Both revisions publish only after the library and preference writes commit together. */
      const result = await commit(planRenameLibrary, { libraryId, libraryName: name.displayName, libraryPath: path })
      if (!result.success) throw new Error(result.conflict ? 'Library or preferences changed during rename' : result.error)
      return { path, snapshots: result.payload.snapshots }
    } catch (error) {
      detachLibrary()
      if (moved) renameSync(path, current.path)
      attachLibrary(current.path)
      throw error
    }
  }, sender)
