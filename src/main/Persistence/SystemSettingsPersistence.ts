import {
  DEFAULT_SYSTEM_SETTINGS,
  SYSTEM_SETTINGS_ID,
  normalizeSystemSettings,
  type SystemSettings
} from '@shared/domain/settings/SystemSettings'
import type { SqlitePersistenceLayer } from './PersistenceTypes'
import { LibraryStateDataAccess } from './sqlite/LibraryStateDataAccess'

/** SQLite settings require no filesystem location metadata. */
export type SystemSettingsPersistenceFields = Record<string, never>

/** All system settings follow the user, including editor font size. */
export const systemSettingsPersistence: SqlitePersistenceLayer<SystemSettings, SystemSettingsPersistenceFields> = {
  kind: 'sqlite',
  query: (id) => {
    if (id !== SYSTEM_SETTINGS_ID) return null
    const settings = LibraryStateDataAccess.read(null, 'system-settings', null)
    if (settings) return normalizeSystemSettings({ ...settings })
    LibraryStateDataAccess.write(null, 'system-settings', null, DEFAULT_SYSTEM_SETTINGS)
    return DEFAULT_SYSTEM_SETTINGS
  },
  command: (_id, transition) => {
    if (!transition.after) {
      LibraryStateDataAccess.delete(null, 'system-settings', null)
      return
    }
    LibraryStateDataAccess.write(null, 'system-settings', null, normalizeSystemSettings({ ...transition.after.data }))
  }
}
