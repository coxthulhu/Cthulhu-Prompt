import { app } from 'electron'
import { join } from 'node:path'

/** Each build profile owns its managed library files. */
export const librariesDirectory = (): string => join(app.getPath('userData'), 'Libraries')
