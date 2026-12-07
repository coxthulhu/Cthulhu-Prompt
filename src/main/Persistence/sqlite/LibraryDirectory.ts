import { app } from 'electron'
import { existsSync, readdirSync, renameSync, rmdirSync } from 'node:fs'
import { basename, dirname, join, resolve } from 'node:path'

/** Each build profile owns its managed library files. */
export const librariesDirectory = (): string => join(app.getPath('userData'), 'Libraries')

/** Moves the previous managed directory and maps the remembered file into its new location. */
export const migrateLibraryDirectory = (lastPath: string | null): string | null => {
  /** Previous and current folders are siblings on the same volume. */
  const previous = join(app.getPath('userData'), 'Workspaces')
  const current = librariesDirectory()
  if (existsSync(previous)) {
    if (!existsSync(current)) {
      renameSync(previous, current)
    } else {
      // A partially moved catalog can resume one file at a time, including SQLite journals.
      for (const entry of readdirSync(previous, { withFileTypes: true })) {
        if (!entry.isFile() || !/\.cthulhuprompt(?:-(?:journal|wal|shm))?$/i.test(entry.name)) continue
        /** Both copies must survive a filename collision. */
        const destination = join(current, entry.name)
        if (existsSync(destination)) throw new Error(`Cannot move library because the destination already exists: ${destination}`)
        renameSync(join(previous, entry.name), destination)
      }
      if (!readdirSync(previous).length) rmdirSync(previous)
    }
  }
  // A retry after the directory move still needs to update the SQLite path.
  return lastPath && dirname(resolve(lastPath)).toLowerCase() === previous.toLowerCase()
    ? join(current, basename(lastPath)) : lastPath
}
